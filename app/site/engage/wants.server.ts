// F2 Want List restock alerts (Trevor, Nov 30 2026). Customers already heart printings into SiteWant (Chase, Card Shop,
// card pages). Every few minutes this checks each wanted printing: when it goes from unavailable to available (a copy
// in a live pack pool or listed in the Card Shop), the customer gets one email and a bell notice. Nothing fires again
// until the printing sells out and comes back. A customer gets at most one alert email per 12 hours (cards that come
// back together share one email). No values in the alert.
import type { EmailDeps } from "../email/outbox.server";
import { sendEmail } from "../email/outbox.server";
import { siteUrl } from "../brand/html";
import { addNotice } from "./notices.server";
import { onceAcrossCopies } from "../core/lease.server";

const norm = (t: unknown) =>
  String(t ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[’‘]/g, "'").trim().replace(/\s+/g, " ");
const ALIASES: Record<string, string> = {
  "sv07: stellar crown": "stellar crown",
  "sv08: surging sparks": "surging sparks",
  "sv09: journey together": "journey together",
  "sv10: destined rivals": "destined rivals",
};

/** The storefront's Want List key for a copy (cardbit-collector-rules.js legacyPrintingKey), as an array. */
export function wantKeyParts(c: { language: string; setName: string; number: string | null; name: string; finish: string }) {
  const set = norm(c.setName);
  return [norm(c.language), ALIASES[set] || set, norm(c.number || c.name), norm(c.finish)];
}

/** Does a stored want key (JSON array of 4, or 5 with the catalog id) match this copy? */
export function wantMatches(key: string, c: Parameters<typeof wantKeyParts>[0] & { tcgplayerId: number | null }) {
  let parts: unknown;
  try {
    parts = JSON.parse(key);
  } catch {
    return false;
  }
  if (!Array.isArray(parts) || parts.length < 4) return false;
  const mine = wantKeyParts(c);
  if (mine.some((v, i) => v !== parts[i])) return false;
  return parts.length < 5 || String(parts[4]) === String(c.tcgplayerId ?? "");
}

const ALERT_GAP_MS = 12 * 3600_000;

export async function checkWantAlerts(deps: EmailDeps, now = new Date()) {
  const { db } = deps;
  const wants = await db.siteWant.findMany({ take: 5000, orderBy: { createdAt: "asc" } });
  if (!wants.length) return { checked: 0, alerted: 0 };
  // Copies a customer could get right now: listed in the Card Shop, or in a live (active, sold) pack pool.
  const packs = await db.sitePack.findMany({ where: { kind: "pack", active: true }, select: { id: true, title: true } });
  const packName = new Map(packs.map((p) => [p.id, p.title]));
  const copies = await db.siteCopy.findMany({
    where: {
      demo: false,
      kind: "card",
      OR: [{ status: "FOR_SALE", restockId: null }, { status: "POOLED", packId: { in: packs.map((p) => p.id) } }],
    },
    select: { language: true, setName: true, number: true, name: true, finish: true, tcgplayerId: true, status: true, packId: true, title: true, image: true },
  });
  const byKey4 = new Map<string, typeof copies>();
  for (const c of copies) {
    const k = JSON.stringify(wantKeyParts(c));
    const list = byKey4.get(k) ?? [];
    list.push(c);
    byKey4.set(k, list);
  }
  const base = siteUrl(deps.env);
  const fresh = new Map<string, { title: string; href: string; where: string; image?: string | null }[]>();
  let alerted = 0;
  for (const w of wants) {
    let k4: string;
    try {
      const p = JSON.parse(w.cardKey);
      if (!Array.isArray(p) || p.length < 4) continue;
      k4 = JSON.stringify(p.slice(0, 4));
    } catch {
      continue;
    }
    const hits = (byKey4.get(k4) ?? []).filter((c) => wantMatches(w.cardKey, c));
    const available = hits.length > 0;
    if (available === w.available) continue;
    // Claim the flip: when several app-site copies run this clock at once, only the one that changed the row alerts.
    const flipped = await db.siteWant.updateMany({ where: { customerId: w.customerId, cardKey: w.cardKey, available: w.available }, data: { available } });
    if (!available || flipped.count !== 1) continue;
    const inPack = hits.find((c) => c.status === "POOLED");
    const where = inPack ? `In the ${packName.get(inPack.packId ?? "") ?? "a"} pack pool` : "For sale from Cardbit in the Trade Market";
    const list = fresh.get(w.customerId) ?? [];
    list.push({ title: hits[0].title, href: `${base}/chase/${encodeURIComponent(w.cardKey)}`, where, image: hits[0].image });
    fresh.set(w.customerId, list);
    await addNotice(db, w.customerId, {
      kind: "want",
      title: `Back on Cardbit: ${hits[0].title}`,
      body: where + ".",
      href: `/chase/${encodeURIComponent(w.cardKey)}`,
      dedupeKey: `want:${w.cardKey}:${now.toISOString().slice(0, 13)}`,
    });
  }
  if (!fresh.size) return { checked: wants.length, alerted: 0 };
  const customers = await db.siteCustomer.findMany({
    where: { id: { in: [...fresh.keys()] }, closedAt: null, frozenAt: null },
    select: { id: true, email: true },
  });
  for (const cu of customers) {
    const cards = fresh.get(cu.id)!;
    // Claim the email the same way: stamp alertedAt only if no alert went out within the gap (one copy wins).
    const claimed = await db.siteWant.updateMany({
      where: { customerId: cu.id, OR: [{ alertedAt: null }, { alertedAt: { lte: new Date(now.getTime() - ALERT_GAP_MS) } }] },
      data: { alertedAt: now },
    });
    const recent = claimed.count === 0 || (await db.siteWant.findFirst({ where: { customerId: cu.id, alertedAt: { gt: new Date(now.getTime() - ALERT_GAP_MS), lt: now } } }));
    if (recent) continue; // bell notice only; the email waits for the gap
    try {
      await sendEmail(deps, "want_restock", cu.email, { cards }, `${cu.id}:${now.toISOString().slice(0, 13)}`);
      await db.siteWant.updateMany({ where: { customerId: cu.id }, data: { alertedAt: now } }); // newly added wants too
      alerted++;
    } catch {
      /* the bell notice is already there; the email outbox retries failures */
    }
  }
  return { checked: wants.length, alerted };
}

let timer: NodeJS.Timeout | null = null;
/** Every 10 minutes in production. SITE_WANT_ALERTS=off disables it. */
export function startWantAlertClock(deps: () => EmailDeps) {
  if (timer || process.env.CARDBIT_SITE !== "on" || process.env.NODE_ENV !== "production" || process.env.SITE_WANT_ALERTS === "off") return;
  timer = setInterval(() => { const d = deps(); void onceAcrossCopies(d.db, "want-alerts", 10 * 60_000, () => checkWantAlerts(d)).catch(() => console.error("Cardbit want alerts will retry.")); }, 10 * 60_000);
  timer.unref();
}

