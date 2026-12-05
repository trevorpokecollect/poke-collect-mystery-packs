// Emotes as reactions (Trevor, Dec 1 2026): "It doesn't make sense to have your character emote 100% of the time.
// I'd rather it be an unlock to have reactions you can use in chat or during pack openings."
//
// - Characters (icons) are idle by default: profiles, chat avatars, the header and the Leaderboard show the still icon.
// - An emote is a reaction your current BitBot performs: sent in chat, added to someone's message, or used on the
//   pack results screen (and shown on that pull in Live Pulls and the chat's big-pull cards).
// - Unlocks: a starter set for everyone, more by level, a mission, and the Spark Shop. Pack Pass Pro and Ultimate
//   unlock every everyday emote right away (their old "4 animated emotes" perk); Legendary stays Ultimate only.
// Art: scripts/site/emotes/make-emotes.mjs -> public/site/img/pass/emotes/<character>-<emote>.svg (plays) and
// .../still/<character>-<emote>.svg (rests). Pure module (no database) so the browser rules and tests share it.
import { ICONS } from "../../lib/cardbit-levels";

export type EmoteSource =
  | { kind: "starter" }
  | { kind: "level"; level: number }
  | { kind: "mission"; mission: string; title: string }
  | { kind: "sparks"; sparks: number }
  | { kind: "ultimate" }
  // Seasonal (Dec 5 2026, Trevor: "holiday chat emotes as unlockables"): usable only while the seasonal theme is on
  // (app/site/core/season.server.ts). Free for everyone, from a level, or bought once with Sparks (kept for next season).
  | { kind: "season"; season: string; level?: number; sparks?: number };

export type Emote = { id: string; name: string; source: EmoteSource };

// Order = how the picker lists them. Claude's defaults (Dec 1 2026); Trevor can move any of them.
export const EMOTES: Emote[] = [
  { id: "hype", name: "Hype", source: { kind: "starter" } },
  { id: "love", name: "Love", source: { kind: "starter" } },
  { id: "sad", name: "Unlucky", source: { kind: "starter" } },
  { id: "think", name: "Hmm", source: { kind: "level", level: 5 } },
  { id: "lol", name: "LOL", source: { kind: "level", level: 10 } },
  { id: "cool", name: "Cool", source: { kind: "mission", mission: "packs-10", title: "Pack Ripper" } },
  { id: "shock", name: "Shocked", source: { kind: "sparks", sparks: 2500 } },
  { id: "legend", name: "Legendary", source: { kind: "ultimate" } },
  // Winter season (Dec 2026). Claude's defaults; Trevor can move any of them.
  { id: "snowball", name: "Snowball", source: { kind: "season", season: "winter" } },
  { id: "cozy", name: "Cozy", source: { kind: "season", season: "winter", level: 5 } },
  { id: "brr", name: "Brr", source: { kind: "season", season: "winter", sparks: 750 } },
];
export const isSeasonEmote = (e: Emote) => e.source.kind === "season";
/** Sparks price of an emote sold in the Spark Shop (regular or seasonal), else null. */
export function emoteSparks(e: Emote): number | null {
  const s = e.source;
  if (s.kind === "sparks") return s.sparks;
  if (s.kind === "season" && s.sparks) return s.sparks;
  return null;
}
const BY_ID = new Map(EMOTES.map((e) => [e.id, e]));
export const emoteById = (id: unknown) => (typeof id === "string" ? BY_ID.get(id) ?? null : null);
export const isEmoteId = (id: unknown): id is string => emoteById(id) !== null;

const CHARACTER_IDS = new Set(ICONS.map((i) => i.id));
/** The BitBot that performs a member's emotes: their icon's character, or Latch for initials. */
export function emoteCharacter(iconId: string | null | undefined): string {
  if (!iconId) return "latch";
  if (CHARACTER_IDS.has(iconId)) return iconId;
  const m = /^(.+)-(?:hype|love|lol|shock|legend|sad|cool|think|snowball|cozy|brr|club)$/.exec(iconId);
  return m && CHARACTER_IDS.has(m[1]) ? m[1] : "latch";
}
export const artId = (character: string, emote: string) => `${character}-${emote}`;
/** "<character>-<emote>" with a known character and emote, or null. */
export function parseArt(art: unknown): { character: string; emote: string } | null {
  if (typeof art !== "string") return null;
  const i = art.lastIndexOf("-");
  if (i < 1) return null;
  const character = art.slice(0, i), emote = art.slice(i + 1);
  return CHARACTER_IDS.has(character) && BY_ID.has(emote) ? { character, emote } : null;
}
export const emoteUrl = (art: string) => `/site/img/pass/emotes/${art}.svg`;
export const emoteStillUrl = (art: string) => `/site/img/pass/emotes/still/${art}.svg`;

export type EmoteContext = {
  level: number;
  tier: string | null | undefined; // plus | pro | ultimate | null
  missions: ReadonlySet<string>; // claimed mission ids
  bought: ReadonlySet<string>; // Spark Shop emotes
  season?: boolean; // seasonal theme on (season.server.ts seasonOn())
};

const passAll = (tier: string | null | undefined) => tier === "pro" || tier === "ultimate";

/** Whether this member can use the emote now, and if not, what unlocks it. */
export function emoteLock(e: Emote, ctx: EmoteContext): null | { code: "level" | "mission" | "sparks" | "ultimate" | "season"; text: string } {
  const s = e.source;
  if (s.kind === "season") {
    if (!ctx.season) return { code: "season", text: "Back Next Winter" };
    if (passAll(ctx.tier)) return null;
    if (s.level && ctx.level < s.level) return { code: "level", text: `Reach Level ${s.level}` };
    if (s.sparks && !ctx.bought.has(e.id)) return { code: "sparks", text: `${s.sparks.toLocaleString("en-US")} Sparks in the Spark Shop` };
    return null;
  }
  if (s.kind === "ultimate") return ctx.tier === "ultimate" ? null : { code: "ultimate", text: "Pack Pass Ultimate" };
  if (s.kind === "starter" || passAll(ctx.tier)) return null;
  if (s.kind === "level") return ctx.level >= s.level ? null : { code: "level", text: `Reach Level ${s.level}` };
  if (s.kind === "mission") return ctx.missions.has(s.mission) ? null : { code: "mission", text: `Complete the ${s.title} Mission` };
  return ctx.bought.has(e.id) ? null : { code: "sparks", text: `${s.sparks.toLocaleString("en-US")} Sparks in the Spark Shop` };
}
export const emoteUnlocked = (id: string, ctx: EmoteContext) => {
  const e = emoteById(id);
  return !!e && emoteLock(e, ctx) === null;
};

/** How each emote is unlocked, for the tray (customer-facing, Title Case). */
export function sourceLabel(e: Emote): string {
  const s = e.source;
  if (s.kind === "starter") return "Starter";
  if (s.kind === "level") return `Level ${s.level}`;
  if (s.kind === "mission") return `${s.title} Mission`;
  if (s.kind === "sparks") return `${s.sparks.toLocaleString("en-US")} Sparks`;
  if (s.kind === "season") return s.level ? `Winter · Level ${s.level}` : s.sparks ? `Winter · ${s.sparks.toLocaleString("en-US")} Sparks` : "Winter · Free";
  return "Ultimate Only";
}

/** The Emote Tray (Rewards page) and the picker data for chat and the results screen. */
export function emoteTray(ctx: EmoteContext, iconId: string | null | undefined) {
  const character = emoteCharacter(iconId);
  const name = ICONS.find((i) => i.id === character)?.name ?? "Latch";
  return {
    character,
    characterName: name,
    // Seasonal emotes show only while the season is on.
    emotes: EMOTES.filter((e) => !isSeasonEmote(e) || ctx.season).map((e) => {
      const lock = emoteLock(e, ctx);
      const art = artId(character, e.id);
      const free = e.source.kind === "starter" || e.source.kind === "ultimate" || (e.source.kind === "season" && !e.source.level && !e.source.sparks);
      const viaPass = !lock && !free && passAll(ctx.tier) && !ownUnlock(e, ctx);
      return {
        id: e.id,
        name: e.name,
        art,
        url: emoteUrl(art),
        still: emoteStillUrl(art),
        unlocked: !lock,
        source: sourceLabel(e),
        how: lock?.text ?? null,
        lockCode: lock?.code ?? null,
        viaPass,
        sparks: emoteSparks(e),
        season: isSeasonEmote(e),
      };
    }),
  };
}
// Unlocked without the Pass (so a lapsed plan keeps it).
function ownUnlock(e: Emote, ctx: EmoteContext) {
  const s = e.source;
  if (s.kind === "level") return ctx.level >= s.level;
  if (s.kind === "mission") return ctx.missions.has(s.mission);
  if (s.kind === "sparks") return ctx.bought.has(e.id);
  if (s.kind === "season") return (!s.level || ctx.level >= s.level) && (!s.sparks || ctx.bought.has(e.id));
  return true;
}

/** Group reactions for display: one pill per emote, newest reactor's art, the viewer's pick marked. */
export function groupReactions(rows: { customerId: string; emote: string; art: string; createdAt?: Date }[], viewerId?: string | null) {
  const out = new Map<string, { emote: string; art: string; still: string; n: number; mine: boolean }>();
  const sorted = [...rows].sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
  for (const r of sorted) {
    if (!BY_ID.has(r.emote)) continue;
    const g = out.get(r.emote) ?? { emote: r.emote, art: r.art, still: emoteStillUrl(r.art), n: 0, mine: false };
    g.n++;
    if (viewerId && r.customerId === viewerId) g.mine = true;
    out.set(r.emote, g);
  }
  return [...out.values()].sort((a, b) => b.n - a.n || EMOTES.findIndex((e) => e.id === a.emote) - EMOTES.findIndex((e) => e.id === b.emote));
}
