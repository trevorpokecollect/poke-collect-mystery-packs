// New packs (Trevor, Dec 11 2026: "a small animated NEW icon on the pack"): pack id -> when its NEW badge comes off.
// Only packs that are on sale show it. public/site/js/cardbit-site-events.js draws the badge.
// Dec 15 2026 9:23 AM CT (Trevor): the badge moves from Grail to Pixel Pack (a week, to Dec 22 midnight CT).
// Dec 18 2026 5:26 PM CT (Trevor): the badge moves from Pixel to Crown + Sapphire (a week, to Dec 25 midnight CT).
// Dec 24 2026 2:39 PM CT (Trevor): only Collector and Chase wear it, for the 7 days they are back (Dec 26 to Jan 2 midnight CT).
// Jan 1 2027: Emerald takes Collector's place at midnight CT on Jan 2 and wears it for its first week.
export const NEW_PACKS: Record<string, string> = { collector: "2027-01-02T06:00:00Z", chase: "2027-01-02T06:00:00Z", emerald: "2027-01-09T06:00:00Z" };
export function freshPacks(active: { id: string }[], at: Date) {
  return active.filter((p) => NEW_PACKS[p.id] && Date.parse(NEW_PACKS[p.id]) > at.getTime()).map((p) => ({ id: p.id, until: NEW_PACKS[p.id] }));
}
