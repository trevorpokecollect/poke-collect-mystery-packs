import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { slipCode, squareHit } from "./mailday-auto.server";

describe("automatic Mail Day photo", () => {
  it("slip code matches the packing slip", () => {
    expect(slipCode("cmxcay6rj0000oe3rv4irz7ms")).toBe("CB-V4IRZ7MS");
  });

  it("makes the bordered 1080 and 480 squares from any photo shape", async () => {
    const photo = await sharp({ create: { width: 1200, height: 900, channels: 3, background: "#884422" } }).jpeg().toBuffer();
    const { img1080, img480 } = await squareHit(photo, { x: 0.4, y: 0.1, w: 0.3, h: 0.8 });
    const [a, b] = await Promise.all([sharp(img1080).metadata(), sharp(img480).metadata()]);
    expect([a.width, a.height, a.format]).toEqual([1080, 1080, "webp"]);
    expect([b.width, b.height]).toEqual([480, 480]);
    // the frame corner stays the page background, the cyan line sits 36px in
    const { data } = await sharp(img1080).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => [...data.subarray((y * 1080 + x) * 3, (y * 1080 + x) * 3 + 3)];
    expect(px(5, 5)[2]).toBeLessThan(40);
    expect(px(540, 38)[1]).toBeGreaterThan(180);
  });

  it("refuses a box too small to be cards", async () => {
    const photo = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#000" } }).jpeg().toBuffer();
    await expect(squareHit(photo, { x: 0, y: 0, w: 0.01, h: 0.5 })).rejects.toThrow(/too small/);
  });

  // Local preview with a real photo: MAILDAY_PREVIEW=/path/photo.jpg MAILDAY_BOX=x,y,w,h npx vitest run mailday-auto
  it.runIf(!!process.env.MAILDAY_PREVIEW && existsSync(process.env.MAILDAY_PREVIEW ?? ""))("preview", async () => {
    const small = await sharp(readFileSync(process.env.MAILDAY_PREVIEW!)).rotate().resize({ width: 1568, height: 1568, fit: "inside" }).jpeg().toBuffer();
    const [x, y, w, h] = (process.env.MAILDAY_BOX ?? "0.2,0.2,0.6,0.6").split(",").map(Number);
    const out = await squareHit(small, { x, y, w, h });
    writeFileSync("/tmp/mailday-preview.webp", out.img1080);
    writeFileSync("/tmp/mailday-small.jpg", small);
  });
});
