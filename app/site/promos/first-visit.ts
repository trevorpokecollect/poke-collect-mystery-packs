// The free pack's first visit (Trevor, Dec 24 2026, on the six fixes to what a new visitor sees from the ad to the tour:
// "Okay let's fix all of that"): pack art in the welcome banner and a smaller cookie box, the email code first inside
// Facebook and Instagram, an email and text step that fits one screen, a bigger card on the free pack's results with
// nothing over it, and the tour started from there.
//
// SITE_FIRST_VISIT (Railway):
//   staff (default)  only a device that opened the preview link on /new-buyer-offers (cookie cb_first=1). Customers see the site
//                    as it was.
//   on               everyone.
//   off              nobody.
// The page carries it as <html data-fv="1">, and the scripts and styles look for that. Nothing here changes what is awarded.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@prisma/client";

type Env = Record<string, string | undefined>;
export type FirstVisitMode = "off" | "staff" | "on";
export const FIRST_COOKIE = "cb_first";
const COOKIE_ON = /(?:^|;\s*)cb_first=1(?:;|$)/;
const KEY = "first-visit:preview-key";

export function firstVisitMode(env: Env = process.env): FirstVisitMode {
  const v = String(env.SITE_FIRST_VISIT ?? "").trim().toLowerCase();
  return v === "off" || v === "on" ? v : "staff";
}

/** Whether this request sees it (server-drawn pages). */
export const firstVisitOn = (request: Request, env: Env = process.env) => {
  const mode = firstVisitMode(env);
  return mode === "on" || (mode === "staff" && COOKIE_ON.test(request.headers.get("cookie") ?? ""));
};

/** Goes in <head>, ahead of every script that looks for data-fv. Pages are the same for everyone, so a staff device is
 *  recognised in the browser. */
export function firstVisitTag(env: Env = process.env) {
  const mode = firstVisitMode(env);
  if (mode === "off") return "";
  const set = `document.documentElement.dataset.fv="1"`;
  return `<script>${mode === "on" ? set : `if(${COOKIE_ON}.test(document.cookie))${set}`}</script>`;
}

/** The secret in the preview link, so it also works signed out (a private tab, or inside Facebook and Instagram). Made once. */
export async function firstVisitKey(db: Pick<PrismaClient, "appValue">) {
  const row = await db.appValue.findUnique({ where: { key: KEY } });
  if (row) return row.value;
  const value = randomBytes(12).toString("base64url");
  return (await db.appValue.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: {} })).value;
}
export async function firstVisitKeyOk(db: Pick<PrismaClient, "appValue">, given: string) {
  const row = given.length >= 12 && given.length <= 64 ? await db.appValue.findUnique({ where: { key: KEY } }) : null;
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return !!row && timingSafeEqual(hash(row.value), hash(given));
}
