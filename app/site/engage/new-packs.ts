// New packs (Trevor, Dec 11 2026: "a small animated NEW icon on the pack"): pack id -> when its NEW badge comes off.
// Only packs that are on sale show it. public/site/js/cardbit-site-events.js draws the badge.
// Dec 15 2026 9:23 AM CT (Trevor): the badge moves from Grail to Pixel Pack (a week, to Dec 22 midnight CT).
export const NEW_PACKS: Record<string, string> = { pixel: "2026-12-22T06:00:00Z" };
export function freshPacks(active: { id: string }[], at: Date) {
  return active.filter((p) => NEW_PACKS[p.id] && Date.parse(NEW_PACKS[p.id]) > at.getTime()).map((p) => ({ id: p.id, until: NEW_PACKS[p.id] }));
}
