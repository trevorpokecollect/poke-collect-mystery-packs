// Automatic Cardbit Discord posts (Trevor, Dec 11 2026):
// - "Make sure to post every daily giveaway into the giveaways discord channel": each Daily Giveaway drawing is posted
//   once to #giveaways (DISCORD_GIVEAWAY_WEBHOOK_URL) soon after its Entry Period opens at 8 PM CT: prize, prize photo,
//   "Worth X Cardbits" (allowed for giveaway prizes since Dec 8 2026), drawing time and the free-entry rules line.
// - "Also put new mythic restocks into drops, as well as new packs, or any other special events": #drops
//   (DISCORD_DROPS_WEBHOOK_URL) gets one post when a pack goes live for customers, one when a published restock puts
//   Mythic cards into a live pack for the first time (shuffles, resets and sell-backs of cards that were pooled
//   before don't count), and one when a staff event (Double XP, Free Shipping, 12 Days deals ...) starts.
// Every post is claimed in AppValue before it is sent, so restarts, replicas and retries never post twice; a failed
// send frees the claim so the next tick retries. The first run only records what is already live (no backlog burst).
// Optional DISCORD_GIVEAWAY_ROLE_ID / DISCORD_DROPS_ROLE_ID ping the opt-in Giveaway Pings / Drop Pings roles.
// No card values except the giveaway prize's. Kill switches: SITE_DISCORD_GIVEAWAY=off, SITE_DISCORD_DROPS=off.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { PrismaClient } from "@prisma/client";
import { siteOrigin } from "../core/auth.server";
import { cardImage } from "../core/card-image";
import { retailOf } from "../core/restock.server";
import { MYTHIC, tierFor, tierRules } from "../store/tiers";
import { drawWindow } from "../../giveaway/rules";
import { ensureSitePrize, roundPrize } from "../promos/giveaway-prizes.server";
import { FRIDAY_ID } from "../core/friday";
import { MADNESS_ID } from "../core/madness";

type Env = NodeJS.ProcessEnv;
const KEY = "cardbit-site:discord-drops:";
const fmtBits = (n: number) => n.toLocaleString("en-US") + " Cardbits";
const CYAN = 0x00e6e1;
const MYTHIC_PINK = 0xff2bd6;
/** A drawing is not announced in its last hour (e.g. a deploy at 7:30 PM): the next one is, at 8 PM. */
const GIVEAWAY_LATE_MS = 60 * 60_000;

export const giveawayDiscordConfigured = (env: Env = process.env) =>
  Boolean(env.DISCORD_GIVEAWAY_WEBHOOK_URL) && env.SITE_DISCORD_GIVEAWAY !== "off";
export const dropsDiscordConfigured = (env: Env = process.env) =>
  Boolean(env.DISCORD_DROPS_WEBHOOK_URL) && env.SITE_DISCORD_DROPS !== "off";

const unix = (d: Date) => Math.floor(d.getTime() / 1000);
const abs = (url: string | null | undefined, origin: string) =>
  !url ? null : /^https:\/\//.test(url) ? url : url.startsWith("/") ? origin + url : null;
const roleId = (raw: string | undefined) => (raw && /^\d{5,25}$/.test(raw) ? raw : null);
function withPing<M extends { content: string; allowed_mentions: { parse: string[]; roles?: string[] } }>(msg: M, role: string | null): M {
  if (!role) return msg;
  return { ...msg, content: `<@&${role}> ${msg.content}`, allowed_mentions: { parse: [], roles: [role] } };
}
/** Short prize name, same rule as the giveaway window (Trevor, Dec 9 2026: no full card name or set numbers). */
export const shortPrizeName = (t: string) =>
  t.replace(/\s+[-\u2013\u2014]\s+.*$/, "").replace(/\s+#?[A-Z]{0,4}\d+\s*\/\s*[A-Z]{0,4}\d+.*$/, "").replace(/\s+\u00b7.*$/, "").replace(/\s*\(.*$/, "").trim() || t;
const RULES_LINE = (origin: string) =>
  `No purchase necessary. Free mail-in entry available. 18+, US only, void where prohibited. Official Rules: ${origin}/official-rules`;

async function claim(db: PrismaClient, key: string, value: unknown) {
  try {
    await db.appValue.create({ data: { key: KEY + key, value: JSON.stringify(value) } });
    return true;
  } catch {
    return false; // already posted (or another copy is posting it)
  }
}
const release = (db: PrismaClient, key: string) => db.appValue.delete({ where: { key: KEY + key } }).catch(() => undefined);

async function send(fetcher: typeof fetch, url: string, body: unknown) {
  const res = await fetcher(`${url}?wait=true`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!res || !res.ok) console.error("[site-discord] drops post failed", res ? `HTTP ${res.status}` : "network");
  return Boolean(res?.ok);
}

/** Claim, send, and free the claim if Discord didn't take it. */
async function postOnce(db: PrismaClient, fetcher: typeof fetch, url: string, key: string, body: unknown, now: Date) {
  if (!(await claim(db, key, { at: now.toISOString() }))) return false;
  if (await send(fetcher, url, body)) return true;
  await release(db, key);
  return false;
}

// ---------- Daily Giveaway → #giveaways ----------

export function giveawayMessage(
  prize: { kind: "card" | "bits"; title: string; subtitle: string | null; image: string | null; bits: number | null },
  win: { day: string; closesAt: Date },
  origin = siteOrigin(),
  role: string | null = null,
) {
  const worth = prize.kind === "card" && prize.bits ? `\nWorth **${fmtBits(prize.bits)}**` : "";
  const link = `${origin}/?giveaway=open&utm_source=discord&utm_medium=social&utm_campaign=daily_giveaway`;
  const image = prize.kind === "card" ? abs(prize.image, origin) : `${origin}/site/assets/cardbit-giveaway-prize.webp`;
  const embed: Record<string, unknown> = {
    title: `Win ${prize.kind === "card" ? shortPrizeName(prize.title) : prize.title}`.slice(0, 250),
    url: link,
    color: CYAN,
    description: [
      prize.subtitle ? prize.subtitle.slice(0, 200) : null,
      worth ? worth.trim() : null,
      `Drawing <t:${unix(win.closesAt)}:F> (<t:${unix(win.closesAt)}:R>)`,
      "",
      `**[Enter Free at cardbit.com](${link})**`,
      "Sign in or make a free account, then tap Enter. Come back every day for more entries.",
      "",
      `-# ${RULES_LINE(origin)}`,
    ].filter((x) => x !== null).join("\n").slice(0, 4000),
    footer: { text: `Daily Giveaway · ${win.day}` },
  };
  if (image) embed.image = { url: image };
  return withPing({
    username: "Cardbit Giveaways",
    avatar_url: `${origin}/site/img/app/icon-192.png`,
    content: `🎁 **Today's Daily Giveaway is open!**`,
    embeds: [embed],
    allowed_mentions: { parse: [] as string[] },
  }, role);
}

/** Posts the open drawing once, after its prize is frozen. Returns what happened (for logs and tests). */
export async function runGiveawayDiscord(db: PrismaClient, fetcher: typeof fetch = fetch, env: Env = process.env, now = new Date()) {
  if (!giveawayDiscordConfigured(env)) return "off";
  const win = drawWindow(now);
  if (win.closesAt.getTime() - now.getTime() < GIVEAWAY_LATE_MS) return "too-late";
  if (await db.appValue.findUnique({ where: { key: KEY + "giveaway:" + win.day } })) return "already-posted";
  const day = await ensureSitePrize(db, now);
  if (!day) return "entries-off";
  const prize = await roundPrize(db, day);
  const msg = giveawayMessage(prize, win, siteOrigin(), roleId(env.DISCORD_GIVEAWAY_ROLE_ID));
  return (await postOnce(db, fetcher, env.DISCORD_GIVEAWAY_WEBHOOK_URL!, "giveaway:" + win.day, msg, now)) ? "posted" : "already-posted-or-failed";
}

/**
 * Staff changed tonight's prize in Card Broker (Dec 17 2026) and ticked "Post the new prize to Discord": one
 * "Prize Upgraded" post with the new prize. No ping. Keyed by day + prize so a double tap posts once.
 */
export async function announcePrizeChange(db: PrismaClient, fetcher: typeof fetch = fetch, env: Env = process.env, now = new Date()) {
  if (!giveawayDiscordConfigured(env)) return "off";
  const win = drawWindow(now);
  if (win.closesAt.getTime() - now.getTime() < 10 * 60_000) return "too-late";
  const prize = await roundPrize(db, win.day);
  const base = giveawayMessage(prize, win, siteOrigin(), null);
  const msg = { ...base, content: `🔄 **Today's Daily Giveaway prize was updated!** Your entries still count.` };
  const key = "giveaway-change:" + win.day + ":" + (prize.title + ":" + (prize.bits ?? 0)).slice(0, 120);
  return (await postOnce(db, fetcher, env.DISCORD_GIVEAWAY_WEBHOOK_URL!, key, msg, now)) ? "posted" : "already-posted-or-failed";
}

// ---------- Grail Escape → #drops (Trevor, Dec 11 2026) ----------
// One post when tonight's card goes into its pack, one when someone pulls it. No card values (same rule as #drops).
type EscapePost = { id: string; state: "live" | "found" | "escaped"; pack: { slug: string; title: string }; card: { name: string; set: string; image: string | null }; endsAt: string; foundBy: string | null };
export function grailEscapeMessage(v: EscapePost, origin = siteOrigin(), role: string | null = null) {
  const url = `${origin}/packs/${v.pack.slug}?utm_source=discord&utm_medium=social&utm_campaign=grail_escape`;
  const ends = new Date(v.endsAt);
  const found = v.state === "found";
  const pic = abs(v.card.image, origin);
  const embed: Record<string, unknown> = {
    title: (found ? `Caught: ${v.card.name}` : `Grail Escape: ${v.card.name}`).slice(0, 250), url, color: CYAN,
    description: (found
      ? [`**${v.foundBy ?? "A collector"}** pulled it from the **${v.pack.title}**.`, "", "Next Grail Escape tomorrow night."]
      : [`${v.card.set}`, `Hiding in the **${v.pack.title}** until <t:${unix(ends)}:t> (<t:${unix(ends)}:R>). Nobody pulls it in time and it escapes.`, "", `**[Open the ${v.pack.title}](${url})**`]
    ).join("\n").slice(0, 4000),
    ...(pic ? { image: { url: pic } } : {}),
  };
  return withPing({
    username: "Cardbit Drops",
    avatar_url: `${origin}/site/img/app/icon-192.png`,
    content: found ? `🏆 **${v.foundBy ?? "A collector"}** caught tonight's Grail Escape!` : `🚨 **Grail Escape!** A grail broke loose and is hiding in the **${v.pack.title}** for one hour.`,
    embeds: [embed],
    allowed_mentions: { parse: [] as string[] },
  }, found ? null : role);
}

/** Posts the start (live) or the catch (found) once each. Escaped nights aren't posted. */
export async function postGrailEscape(db: PrismaClient, v: EscapePost, fetcher: typeof fetch = fetch, env: Env = process.env, now = new Date()) {
  if (!dropsDiscordConfigured(env) || v.state === "escaped") return false;
  const msg = grailEscapeMessage(v, siteOrigin(), roleId(env.DISCORD_DROPS_ROLE_ID));
  return postOnce(db, fetcher, env.DISCORD_DROPS_WEBHOOK_URL!, `grail-escape:${v.id}:${v.state}`, msg, now);
}

// ---------- Drops → #drops ----------

type LivePack = { id: string; title: string; priceBits: number; cardsPerPack: number; style: string; limitedUntil: Date | null; limitedLabel: string | null };
const shareDir = join(process.cwd(), "public", "site", "share");
const packArt = (id: string, origin: string) =>
  /^[a-z0-9-]{1,40}$/.test(id) && existsSync(join(shareDir, `cardbit-share-${id}.png`)) ? `${origin}/site/share/cardbit-share-${id}.png` : null;

export function packMessage(p: LivePack, origin = siteOrigin(), role: string | null = null, art = packArt(p.id, origin)) {
  const url = `${origin}/packs/${p.id}?utm_source=discord&utm_medium=social&utm_campaign=new_pack`;
  const what = p.style === "box" ? "box" : "pack";
  const lines = [
    `**${fmtBits(p.priceBits)}** · ${p.cardsPerPack} ${p.cardsPerPack === 1 ? "item" : "items"} per ${what}`,
    p.limitedUntil ? `${p.limitedLabel || "Limited"}: on sale until <t:${unix(p.limitedUntil)}:F> (<t:${unix(p.limitedUntil)}:R>)` : null,
    "",
    `**[Open It at cardbit.com](${url})**`,
  ].filter((x) => x !== null);
  const embed: Record<string, unknown> = { title: `New: ${p.title}`.slice(0, 250), url, color: CYAN, description: lines.join("\n") };
  if (art) embed.image = { url: art };
  return withPing({
    username: "Cardbit Drops",
    avatar_url: `${origin}/site/img/app/icon-192.png`,
    content: `🆕 **${p.title}** is live on Cardbit!`,
    embeds: [embed],
    allowed_mentions: { parse: [] as string[] },
  }, role);
}

export function mythicMessage(p: { id: string; title: string }, cards: { name: string; setName: string; image: string | null }[], origin = siteOrigin(), role: string | null = null) {
  const url = `${origin}/packs/${p.id}?utm_source=discord&utm_medium=social&utm_campaign=mythic_restock`;
  const n = cards.length;
  const list = cards.slice(0, 10).map((c) => `• ${c.name} · ${c.setName}`.slice(0, 160));
  if (n > 10) list.push(`• and ${n - 10} more`);
  const pics = cards.map((c) => abs(c.image, origin)).filter((x): x is string => !!x).slice(0, 4);
  // Discord shows up to 4 embeds sharing one url as a picture grid.
  const embeds: Record<string, unknown>[] = [
    { title: `${n} New Mythic ${n === 1 ? "Card" : "Cards"} in the ${p.title}`.slice(0, 250), url, color: MYTHIC_PINK, description: [...list, "", `**[Open the ${p.title}](${url})**`].join("\n").slice(0, 4000), ...(pics[0] ? { image: { url: pics[0] } } : {}) },
    ...pics.slice(1).map((u) => ({ url, image: { url: u } })),
  ];
  return withPing({
    username: "Cardbit Drops",
    avatar_url: `${origin}/site/img/app/icon-192.png`,
    content: `✨ **Mythic restock!** Fresh Mythic ${n === 1 ? "card" : "cards"} just landed in the **${p.title}**.`,
    embeds,
    allowed_mentions: { parse: [] as string[] },
  }, role);
}

export function eventMessage(e: { title: string; endsAt: Date; packTitle?: string | null }, origin = siteOrigin(), role: string | null = null) {
  const url = `${origin}/?utm_source=discord&utm_medium=social&utm_campaign=event`;
  return withPing({
    username: "Cardbit Drops",
    avatar_url: `${origin}/site/img/app/icon-192.png`,
    content: `🎉 **${e.title}** is on now!`,
    embeds: [{
      title: e.title.slice(0, 250), url, color: CYAN,
      description: [e.packTitle ? `On the ${e.packTitle}` : null, `Ends <t:${unix(e.endsAt)}:F> (<t:${unix(e.endsAt)}:R>)`, "", `**[Go to cardbit.com](${url})**`].filter((x) => x !== null).join("\n"),
    }],
    allowed_mentions: { parse: [] as string[] },
  }, role);
}

// Monday Madness and Friday Five come back every week and have their own posts, so they never count as a new pack (Dec 27 and 30 2026).
const livePackWhere = (now: Date) => ({ active: true, kind: "pack", NOT: { id: { in: [MADNESS_ID, FRIDAY_ID] } }, OR: [{ limitedUntil: null }, { limitedUntil: { gt: now } }] });

/** First run: remember what is already live so only later launches, restocks and events are posted. */
async function seeded(db: PrismaClient, now: Date) {
  const row = await db.appValue.findUnique({ where: { key: KEY + "seeded" } });
  if (row) return new Date(JSON.parse(row.value).at as string);
  if (!(await claim(db, "seeded", { at: now.toISOString() }))) return null; // another copy is seeding
  const [packs, events] = await Promise.all([
    db.sitePack.findMany({ where: livePackWhere(now), select: { id: true } }),
    db.siteEvent.findMany({ where: { startsAt: { lte: now }, endsAt: { gt: now } }, select: { id: true } }),
  ]);
  for (const p of packs) await claim(db, "pack:" + p.id, { at: now.toISOString(), seeded: true });
  for (const e of events) await claim(db, "event:" + e.id, { at: now.toISOString(), seeded: true });
  return null;
}

/** New Mythic cards (pooled for the first time) in recent restocks of live packs. */
export async function pendingMythicRestocks(db: PrismaClient, since: Date, now = new Date()) {
  const floor = new Date(Math.max(since.getTime(), now.getTime() - 24 * 60 * 60_000));
  const restocks = await db.siteRestock.findMany({
    where: { status: "LIVE", liveAt: { gt: floor } },
    select: { id: true, packId: true, version: true, note: true, liveAt: true, addIds: true, tiers: true, tierRules: true },
    orderBy: { liveAt: "asc" },
  });
  // A pack's Starting Pool (version 1, recorded lazily by ensureBaseline, even for packs on sale for weeks) is not a
  // restock, so it never posts (Dec 11 2026 fix).
  // Grail Escape adds/removes its one card on top of a pack for an hour: that has its own post (Dec 11 2026).
  const withMythic = restocks.filter((r) => r.version !== 1 && r.note !== "Starting Pool" && !(r.note ?? "").startsWith("Grail Escape") && Number((r.tiers as Record<string, number> | null)?.[MYTHIC] ?? 0) > 0);
  if (!withMythic.length) return [];
  const posted = new Set((await db.appValue.findMany({ where: { key: { in: withMythic.map((r) => KEY + "restock:" + r.id) } }, select: { key: true } })).map((r) => r.key));
  // When each pack's launch was posted (or seeded). A restock that went live before that is part of the launch pool:
  // the "New pack" post covers it, so no Mythic restock post as well (Dec 11 2026 fix).
  const launched = new Map((await db.appValue.findMany({ where: { key: { in: [...new Set(withMythic.map((r) => KEY + "pack:" + r.packId))] } }, select: { key: true, value: true } }))
    .map((row) => { let at = NaN; try { at = new Date(JSON.parse(row.value).at).getTime(); } catch { /* bad row */ } return [row.key.slice((KEY + "pack:").length), at]; }));
  const packs = new Map((await db.sitePack.findMany({ where: { id: { in: [...new Set(withMythic.map((r) => r.packId))] }, ...livePackWhere(now) }, select: { id: true, title: true } })).map((p) => [p.id, p]));
  const out: { restockId: string; pack: { id: string; title: string }; cards: { name: string; setName: string; image: string | null }[] }[] = [];
  for (const r of withMythic) {
    const pack = packs.get(r.packId);
    if (!pack || posted.has(KEY + "restock:" + r.id)) continue;
    const launchAt = launched.get(r.packId);
    if (launchAt === undefined) continue; // launch not posted yet: decide after it is
    if (!Number.isFinite(launchAt) || !r.liveAt || r.liveAt.getTime() <= launchAt) { out.push({ restockId: r.id, pack, cards: [] }); continue; }
    const ids = Array.isArray(r.addIds) ? (r.addIds as string[]) : [];
    const copies = await db.siteCopy.findMany({
      where: { id: { in: ids }, status: "POOLED", packId: r.packId },
      select: { id: true, name: true, setName: true, image: true, tcgplayerId: true, printingKey: true, condition: true, retailBits: true },
    });
    const retail = await retailOf(db, copies);
    const rules = tierRules(r.tierRules);
    const mythic = copies.filter((_, i) => tierFor(retail[i], rules) === MYTHIC);
    if (!mythic.length) continue;
    // Only cards entering a pack for the first time: a card that was pooled before (shuffle, reset, sell-back) isn't new.
    const pooled = await db.siteCopyEvent.groupBy({ by: ["copyId"], where: { copyId: { in: mythic.map((c) => c.id) }, toStatus: "POOLED" }, _count: { _all: true } });
    const times = new Map(pooled.map((g) => [g.copyId, g._count._all]));
    const fresh = mythic.filter((c) => times.get(c.id) === 1); // no POOLED event at all = pooled by an older path, not new
    out.push({ restockId: r.id, pack, cards: fresh.map((c) => ({ name: c.name, setName: c.setName, image: cardImage(c) })) });
  }
  return out;
}

/** Events that start in the middle of the night and are announced in the morning instead (event id -> first post time). */
const EVENT_POST_FROM: Record<string, string> = {
  evt_topup_spin_20261228: "2026-12-28T15:05:00Z", // the all-day $35 Free Pack (Trevor, Dec 27 2026): 9:05 AM CT
  cmy8vabwv0004p63qy7qljhq3: "2026-12-31T15:05:00Z", // the same on New Year's Eve (Trevor, Dec 29 2026): 9:05 AM CT
  cmy8vabl40004lf3qr6mph2gz: "2026-12-30T15:05:00Z", // Double XP, all day Wednesday
  cmy8vabre0007lm3szfmlw1n8: "2026-12-30T15:05:00Z", // Double Sparks, all day Wednesday
  cmy8vac2h0009p63srq1gve91: "2027-01-01T15:05:00Z", // 20% bonus, all day Friday
};
const heldUntilMorning = (id: string, now: Date) => id in EVENT_POST_FROM && now < new Date(EVENT_POST_FROM[id]);

/** One pass: new live packs, new Mythic restocks, events that just started. */
export async function runDropsDiscord(db: PrismaClient, fetcher: typeof fetch = fetch, env: Env = process.env, now = new Date()) {
  if (!dropsDiscordConfigured(env)) return { state: "off", posted: 0 };
  const since = await seeded(db, now);
  if (!since) return { state: "seeded", posted: 0 };
  const url = env.DISCORD_DROPS_WEBHOOK_URL!;
  const role = roleId(env.DISCORD_DROPS_ROLE_ID);
  const origin = siteOrigin();
  let posted = 0;

  const packs = await db.sitePack.findMany({
    where: livePackWhere(now),
    select: { id: true, title: true, priceBits: true, cardsPerPack: true, style: true, limitedUntil: true, limitedLabel: true },
    orderBy: { sortOrder: "asc" },
  });
  const seen = new Set((await db.appValue.findMany({ where: { key: { in: packs.map((p) => KEY + "pack:" + p.id) } }, select: { key: true } })).map((r) => r.key));
  for (const p of packs.filter((x) => !seen.has(KEY + "pack:" + x.id)).slice(0, 3)) {
    if (await postOnce(db, fetcher, url, "pack:" + p.id, packMessage(p, origin, role), now)) posted++;
  }

  for (const r of (await pendingMythicRestocks(db, since, now)).slice(0, 3)) {
    if (!r.cards.length) {
      await claim(db, "restock:" + r.restockId, { at: now.toISOString(), skipped: "no first-time Mythic cards" });
      continue;
    }
    if (await postOnce(db, fetcher, url, "restock:" + r.restockId, mythicMessage(r.pack, r.cards, origin, role), now)) posted++;
  }

  const events = await db.siteEvent.findMany({ where: { startsAt: { lte: now, gt: new Date(now.getTime() - 24 * 60 * 60_000) }, endsAt: { gt: now } }, orderBy: { startsAt: "asc" } });
  const seenEvents = new Set((await db.appValue.findMany({ where: { key: { in: events.map((e) => KEY + "event:" + e.id) } }, select: { key: true } })).map((r) => r.key));
  const packTitles = new Map((await db.sitePack.findMany({ where: { id: { in: events.map((e) => e.packId).filter((x): x is string => !!x) } }, select: { id: true, title: true } })).map((p) => [p.id, p.title]));
  for (const e of events.filter((x) => !seenEvents.has(KEY + "event:" + x.id) && !heldUntilMorning(x.id, now)).slice(0, 3)) {
    if (await postOnce(db, fetcher, url, "event:" + e.id, eventMessage({ title: e.title, endsAt: e.endsAt, packTitle: e.packId ? packTitles.get(e.packId) : null }, origin, role), now)) posted++;
  }
  return { state: "ran", posted };
}
