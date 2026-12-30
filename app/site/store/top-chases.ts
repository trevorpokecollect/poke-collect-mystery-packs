// Top Chases: the biggest hits still in each pack, by the pack tiles' own rule (public/site/assets/cardbit-storefront.js ownChases
// and sharedChases; top-chases.test.ts compares the two on random pools). Used where the storefront isn't the one drawing: the
// new-collector tour (promos/tour.server.ts). Trevor, Dec 25 2026: "I particularly like showing the top chases of the day".
//   - highest value first; LEGEND halves, BREAK and Energy cards (chase appeal 0) only when nothing else is left;
//   - a printing headlines one pack: the pack where it is the higher tier, else the pack the card lives in, else the one where it is the bigger hit for the price;
//   - Monday Madness and Friday Five draw from every pack, so they sit outside that rule: they show their own biggest hits and take none off a pack.
export type ChaseCard = { id: string; name: string; kind: string; image?: string | null; appeal?: number; tier?: string | null; remaining?: number; priceBits: number | null; buybackBits?: number | null; retailBits?: number | null; sameCard: string };
export type ChasePack<C extends ChaseCard = ChaseCard> = { id: string; priceBits: number; remaining: number; cards: readonly C[]; blend?: { sources?: readonly string[] } | null };
type Entry<C> = { card: C; key: string; value: number };

const SLOTS = 3;
const FROM_ALL = new Set(["madness-box", "friday-five"]);
const TIERS = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic"];
const appealOf = (c: ChaseCard) => (Number.isFinite(c.appeal) ? (c.appeal as number) : 1);
const whole = (n: unknown) => (Number.isSafeInteger(n) && (n as number) > 0 ? (n as number) : null);

function ownChases<C extends ChaseCard>(pack: ChasePack<C>): Entry<C>[] {
  if (!(pack.remaining > 0)) return [];
  const best = new Map<string, Entry<C>>();
  for (const card of pack.cards) {
    if (card.remaining === 0) continue;
    const value = whole(card.priceBits) ?? whole(card.buybackBits) ?? whole(card.retailBits);
    if (value == null) continue;
    const slot = card.kind === "slab" ? `slab:${card.id}` : card.sameCard, had = best.get(slot);
    if (!had || value > had.value) best.set(slot, { card, key: card.sameCard, value });
  }
  return [...best.values()].sort((a, b) => Number(appealOf(b.card) > 0) - Number(appealOf(a.card) > 0) || b.value - a.value || appealOf(b.card) - appealOf(a.card) || a.key.localeCompare(b.key));
}

/** The top chases of every pack, biggest first. A pack with nothing of its own left to show has an empty list. */
export function topChases<C extends ChaseCard>(all: readonly ChasePack<C>[], perPack = SLOTS): Map<string, C[]> {
  const packs = all.filter((p) => !FROM_ALL.has(p.id)), lists = new Map(all.map((p) => [p.id, ownChases(p)])), byId = new Map(packs.map((p) => [p.id, p]));
  const ratio = (p: ChasePack<C>, x: Entry<C>) => x.value / Math.max(Number(p.priceBits) || 1, 1);
  const lends = (a?: ChasePack<C>, b?: ChasePack<C>) => !!a && !!b && !!b.blend?.sources?.includes(a.id);
  const homeFirst = (p: ChasePack<C>, other: string) => { const o = byId.get(other); return Number(lends(p, o)) - Number(lends(o, p)); };
  const tierOf = (x: Entry<C>) => TIERS.indexOf(x.card.tier ?? "");
  const pick = (owner: Map<string, string>, id: string) => lists.get(id)!.filter((x) => !owner.has(x.key) || owner.get(x.key) === id);
  let owner = new Map<string, string>();
  for (let pass = 0; pass < 12; pass++) {
    const shown = new Map(packs.map((p) => [p.id, pick(owner, p.id).slice(0, SLOTS)])), best = new Map<string, { id: string; r: number; t: number }>();
    for (const p of packs) for (const x of shown.get(p.id)!) {
      const b = best.get(x.key), r = ratio(p, x), t = tierOf(x);
      if (!b || (t - b.t || homeFirst(p, b.id) || r - b.r || (p.id < b.id ? 1 : -1)) > 0) best.set(x.key, { id: p.id, r, t });
    }
    const next = new Map([...owner].filter(([k, id]) => best.get(k)?.id === id || (!best.has(k) && (shown.get(id) ?? []).some((x) => x.key === k))));
    for (const [k, b] of best) next.set(k, b.id);
    const same = next.size === owner.size && [...next].every(([k, id]) => owner.get(k) === id);
    owner = next;
    if (same) break;
  }
  return new Map(all.map((p) => {
    if (FROM_ALL.has(p.id)) return [p.id, lists.get(p.id)!.slice(0, perPack).map((x) => x.card)];
    const picked = pick(owner, p.id).slice(0, SLOTS), rest = lists.get(p.id)!.filter((x) => !owner.has(x.key));
    return [p.id, [...picked, ...rest].slice(0, perPack).map((x) => x.card)];
  }));
}

/** "Sylveon - 070/SV-P" -> "Sylveon", "Lucario & Melmetal GX (Secret)" -> "Lucario & Melmetal GX". */
export const chaseName = (name: string) => name.replace(/\s*[-–]\s*#?[A-Z]*\d+[A-Z]?(?:\s*\/\s*[A-Z0-9-]+)?\s*$/i, "").replace(/\s*\([^)]*\)\s*$/, "").trim() || name;

/** A sharper copy than the list picture (400 px wide), through our own picture route. Slab pictures are ours already. */
export function chasePicture(image: string) {
  const m = /^https:\/\/product-images\.tcgplayer\.com\/fit-in\/\d+x\d+\/(\d{1,10})\.jpg$/.exec(image);
  if (m) return `/api/card-image?w=400&u=${encodeURIComponent(`https://product-images.tcgplayer.com/fit-in/1000x1000/${m[1]}.jpg`)}`;
  return /^https:\/\/(app|cardbit)\.cardbroker\.app\/card-image\/unlimited\/\d{1,10}\.jpg$/.test(image) ? `/api/card-image?w=400&u=${encodeURIComponent(image)}` : image;
}
