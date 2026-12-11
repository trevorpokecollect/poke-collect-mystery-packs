// New packs (Trevor, Dec 11 2026: "a small animated NEW icon on the pack"): pack id -> when its NEW badge comes off.
// Only packs that are on sale show it. public/site/js/cardbit-site-events.js draws the badge.
export const NEW_PACKS: Record<string, string> = { grail: "2026-12-18T06:00:00Z" };
export function freshPacks(active: { id: string }[], at: Date) {
  return active.filter((p) => NEW_PACKS[p.id] && Date.parse(NEW_PACKS[p.id]) > at.getTime()).map((p) => ({ id: p.id, until: NEW_PACKS[p.id] }));
}
