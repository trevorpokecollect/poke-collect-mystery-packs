import { describe, expect, it } from "vitest";
import { loadStaffPreviewStarts, staffPreviewAt } from "./staff-preview.server";

// Free Pack Chance opens at 10 AM CT, so staff can check it from 7 PM CT the evening before (Trevor, Dec 25 2026:
// "We just need to fully test how the free pack works"). Every other event keeps its 8 hours.
describe("staff preview hours", () => {
  const at = Date.UTC(2026, 11, 26, 16), H = 3600_000;
  it("shows the Free Pack Chance 15 hours early to staff only, and other events 8 hours early", async () => {
    const rows = [{ kind: "free_pack_chance", startsAt: new Date(at) }, { kind: "double_xp", startsAt: new Date(at + H) }];
    await loadStaffPreviewStarts({ siteEvent: { findMany: async () => rows } } as never, new Date(at - 14 * H));
    const staff = (h: number) => staffPreviewAt("tester@cardbit.com", new Date(at - h * H))?.getTime() ?? null;
    expect(staff(15.1)).toBeNull();
    expect(staff(14.5)).toBe(at + 60_000);
    expect(staff(7.5)).toBe(at + 60_000); // the 11 AM event still has 8.5 hours to go
    expect(staff(6.5)).toBe(at + H + 60_000);
    expect(staffPreviewAt("buyer@example.com", new Date(at - 2 * H))).toBeNull();
  });
});
