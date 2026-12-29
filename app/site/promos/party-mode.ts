// The New Year's Eve Party Poppers setting (SITE_NYE) and what follows from it alone: when pages load the party script and
// show its rules. No database here, so the page shell and the help bot can read it. The event: party-poppers.server.ts.
type Env = NodeJS.ProcessEnv;
export const STAFF_BEFORE_MS = 12 * 3600_000;

export type PartyConfig = {
  id: string; startsAt: string; endsAt: string;
  /** Optional: staff accounts see the bar and get preview poppers from this time. */
  staffFrom: string | null;
  big: { bitsPer: number; prizes: { at: string; copyId: string; name?: string }[] };
  sealed: { bitsPer: number; copyIds: string[] };
};
const posInt = (v: unknown, min: number, max: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : null);
const idOk = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9]{6,60}$/i.test(v);

/** Parse SITE_NYE. Null when unset or broken (logged), so a bad setting turns the event off, never on wrong. */
export function partyConfig(env: Env = process.env): PartyConfig | null {
  const raw = env.SITE_NYE?.trim();
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, any>;
    const id = typeof v.id === "string" && /^[a-z0-9-]{3,40}$/.test(v.id) ? v.id : null;
    const s = Date.parse(v.startsAt), e = Date.parse(v.endsAt);
    if (!id || !(s < e)) throw new Error("id/startsAt/endsAt");
    const bigPer = posInt(v.big?.bitsPer, 1000, 100_000_000), sealedPer = posInt(v.sealed?.bitsPer, 1000, 100_000_000);
    if (!bigPer || !sealedPer || !Array.isArray(v.big.prizes) || !Array.isArray(v.sealed.copyIds)) throw new Error("big/sealed");
    const prizes = (v.big.prizes as { at?: string; copyId?: unknown; name?: unknown }[]).map((p) => {
      const at = Date.parse(String(p.at));
      if (!idOk(p.copyId) || !(at >= s && at < e)) throw new Error("big prize");
      return { at: new Date(at).toISOString(), copyId: p.copyId, ...(typeof p.name === "string" && p.name.trim() ? { name: p.name.trim().slice(0, 80) } : {}) };
    }).sort((a, b) => a.at.localeCompare(b.at));
    const copyIds = [...new Set((v.sealed.copyIds as unknown[]).filter(idOk))];
    if (new Set([...prizes.map((p) => p.copyId), ...copyIds]).size !== prizes.length + copyIds.length) throw new Error("a copy is listed twice");
    const sf = v.staffFrom == null ? NaN : Date.parse(v.staffFrom);
    return { id, startsAt: new Date(s).toISOString(), endsAt: new Date(e).toISOString(), staffFrom: Number.isFinite(sf) && sf < s ? new Date(sf).toISOString() : null, big: { bitsPer: bigPer, prizes }, sealed: { bitsPer: sealedPer, copyIds } };
  } catch (err) {
    console.error("[nye] SITE_NYE ignored:", (err as Error).message);
    return null;
  }
}

/** Whether pages load the party script: from 12 hours before (or the staff time) until the results stop mattering. */
export function partyPage(now = Date.now(), env: Env = process.env) {
  const c = partyConfig(env);
  if (!c) return null;
  const from = Math.min(Date.parse(c.startsAt) - STAFF_BEFORE_MS, c.staffFrom ? Date.parse(c.staffFrom) : Infinity);
  return now >= from && now < Date.parse(c.endsAt) + 14 * 86_400_000 ? { startsAt: c.startsAt, endsAt: c.endsAt, now: new Date(now).toISOString() } : null;
}

const BLOCK = /<!--party:start-->[\s\S]*?<!--party:end-->/g;
/** How It Works / Policies copy between <!--party:start--> and <!--party:end--> shows once the event is set up (partyPage). */
export const withPartyCopy = (html: string, on = !!partyPage()) => (on ? html.replace(/<!--party:(start|end)-->/g, "") : html.replace(BLOCK, ""));
