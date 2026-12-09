import { describe, expect, it } from "vitest";
import { PNG } from "pngjs";
import { trimStill } from "./trim.server";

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
