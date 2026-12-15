import { describe, expect, it } from "vitest";
import { boxPicture, keyEdgeWhite } from "./box-cutout.server";

describe("booster box cutout", () => {
  it("clears edge white, keeps white inside the box, trims to the box", () => {
    const w = 40, h = 40, data = new Uint8Array(w * h * 4).fill(255);
    // a red box 10..29 with a white window 15..19 inside it
    for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) {
      const i = (y * w + x) * 4, inner = x >= 15 && x < 20 && y >= 15 && y < 20;
      data[i] = 255; data[i + 1] = inner ? 255 : 0; data[i + 2] = inner ? 255 : 0;
    }
    const box = keyEdgeWhite({ data, width: w, height: h })!;
    expect(data[3]).toBe(0); // corner cleared
    expect(data[(17 * w + 17) * 4 + 3]).toBe(255); // inner white kept
    expect(box.left).toBeLessThanOrEqual(10);
    expect(box.left + box.width - 1).toBeGreaterThanOrEqual(29);
    expect(box.width).toBeLessThan(24);
  });
  it("rewrites only TCGplayer booster box pictures", () => {
    const u = "https://tcgplayer-cdn.tcgplayer.com/product/610931_in_1000x1000.jpg";
    expect(boxPicture(u, "sealed", "Booster Box")).toBe("/api/card-image?cut=box&u=" + encodeURIComponent(u));
    expect(boxPicture(u, "sealed", "Booster Pack")).toBe(u);
    expect(boxPicture(u, "card", null)).toBe(u);
    expect(boxPicture("https://example.com/x.jpg", "sealed", "Booster Box")).toBe("https://example.com/x.jpg");
  });
});
