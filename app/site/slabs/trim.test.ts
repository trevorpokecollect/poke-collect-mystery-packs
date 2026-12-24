import { describe, expect, it } from "vitest";
import { PNG } from "pngjs";
import { trimStill, webpStillCached } from "./trim.server";

function png(w: number, h: number, box?: [number, number, number, number]) {
  const p = new PNG({ width: w, height: h });
  p.data.fill(0);
  if (box) for (let y = box[1]; y < box[3]; y++) for (let x = box[0]; x < box[2]; x++) { const i = (y * w + x) * 4; p.data[i] = 200; p.data[i + 3] = 255; }
  return new Uint8Array(PNG.sync.write(p));
}

describe("trimStill", () => {
  it("crops a transparent still to the slab plus a small margin", () => {
    const out = PNG.sync.read(Buffer.from(trimStill(png(200, 200, [70, 30, 130, 130]))));
    // slab 60x100, pad 3% of 100 = 3 px each side
    expect([out.width, out.height]).toEqual([66, 106]);
  });
  it("leaves JPEGs, opaque and empty stills alone", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
    expect(trimStill(jpeg)).toBe(jpeg);
    const opaque = png(20, 20, [0, 0, 20, 20]);
    expect(trimStill(opaque)).toBe(opaque);
    const empty = png(20, 20);
    expect(trimStill(empty)).toBe(empty);
  });
});

describe("webpStillCached", () => {
  // VP8X canvas size: 24-bit little-endian width - 1 and height - 1 at bytes 24 and 27
  const size = (b: Uint8Array) => [1 + (b[24] | (b[25] << 8) | (b[26] << 16)), 1 + (b[27] | (b[28] << 8) | (b[29] << 16))];

  it("shrinks a still to the asked width and keeps the full one apart", async () => {
    const still = png(400, 600, [10, 10, 390, 590]);
    const small = await webpStillCached("t/1/still-220.webp", still, 220);
    const full = await webpStillCached("t/1/still.webp", still);
    expect(size(small!)).toEqual([220, 330]);
    expect(size(full!)).toEqual([400, 600]);
    expect(small!.length).toBeLessThan(full!.length);
  });

  it("never enlarges a still that is already small", async () => {
    expect(size((await webpStillCached("t/2/still-220.webp", png(100, 150, [5, 5, 95, 145]), 220))!)).toEqual([100, 150]);
  });
});
