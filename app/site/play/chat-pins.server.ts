// Hidden chat pins (Trevor, Dec 21 2026: "Once you hide the vote or announcement, let's have it not come back until the
// next announcement or next vote"). Hiding a pinned card is saved on the account, so it stays hidden on every device and
// browser the collector uses. A hide covers one announcement (its id) or one Pull of the Week vote (its week key), so
// the next announcement or vote shows again.
// Storage: SitePlayEvent "chat_pin_hide" {pin: "ann" | "potw", key}.
import type { PrismaClient } from "@prisma/client";
import { votingWeekKey } from "../engage/pull-of-week.server";
import { ChatError } from "./chat.server";

export const CHAT_PIN_HIDE = "chat_pin_hide";
const KEEP = 20;
export type HiddenPins = { ann: string[]; potw: string[] };

/** The pins this collector has hidden, newest first (the last KEEP hides are plenty: older pins have ended). */
export async function hiddenPins(db: PrismaClient, customerId: string): Promise<HiddenPins> {
  const rows = await db.sitePlayEvent.findMany({ where: { customerId, kind: CHAT_PIN_HIDE }, select: { detail: true }, orderBy: { createdAt: "desc" }, take: KEEP });
  const out: HiddenPins = { ann: [], potw: [] };
  for (const { detail } of rows) {
    const d = (detail ?? {}) as { pin?: unknown; key?: unknown };
    if ((d.pin === "ann" || d.pin === "potw") && typeof d.key === "string") out[d.pin].push(d.key);
  }
  return out;
}

/** Hide one announcement (by id) or this week's vote (the server picks the week). Hiding twice saves once. */
export async function hidePin(db: PrismaClient, customerId: string, pin: unknown, id: unknown, now = new Date()): Promise<void> {
  let key: string;
  if (pin === "potw") key = votingWeekKey(now);
  else if (pin === "ann") {
    if (typeof id !== "string" || !id || id.length > 64 || !(await db.siteChatAnnouncement.findUnique({ where: { id }, select: { id: true } }))) throw new ChatError("bad_id", "Choose an announcement.");
    key = id;
  } else throw new ChatError("bad_pin", "Choose what to hide.");
  if ((await hiddenPins(db, customerId))[pin].includes(key)) return;
  await db.sitePlayEvent.create({ data: { customerId, kind: CHAT_PIN_HIDE, detail: { pin, key }, createdAt: now } });
}
