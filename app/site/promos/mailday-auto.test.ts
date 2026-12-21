import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { blurAreas, redactBoxes, slipCode, squareHit, turnOf, uprightTurn } from "./mailday-auto.server";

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

  it("turns the cards upright: a sideways (landscape) crop becomes portrait inside the square", async () => {
    // a wide red bar = a card lying on its side; turned 90° it should run top to bottom
    const photo = await sharp({ create: { width: 1000, height: 1000, channels: 3, background: "#000" } })
      .composite([{ input: await sharp({ create: { width: 800, height: 300, channels: 3, background: "#ff0000" } }).png().toBuffer(), left: 100, top: 350 }])
      .jpeg()
      .toBuffer();
    const box = { x: 0.1, y: 0.35, w: 0.8, h: 0.3 };
    const red = async (img: Buffer, x: number, y: number) => {
      const { data } = await sharp(img).raw().toBuffer({ resolveWithObject: true });
      return data[(y * 1080 + x) * 3];
    };
    const flat = (await squareHit(photo, box)).img1080;
    const turned = (await squareHit(photo, box, [], 90)).img1080;
    // left middle: the flat card reaches the frame edge; turned, it's the dark blurred side
    expect(await red(flat, 100, 540)).toBeGreaterThan(150);
    expect(await red(turned, 540, 100)).toBeGreaterThan(150);
    expect(await red(turned, 100, 540)).toBeLessThan(await red(flat, 100, 540));
  });

  it("reads turns and only trusts a sure AI answer", async () => {
    expect([turnOf(90), turnOf("270"), turnOf(-90), turnOf(45), turnOf(null), turnOf("")]).toEqual([90, 270, 270, null, null, null]);
    const crop = await sharp({ create: { width: 40, height: 20, channels: 3, background: "#123456" } }).jpeg().toBuffer();
    let calls = 0;
    const sure = async () => (calls++, { turn: 90 as const, confident: true });
    expect(await uprightTurn(crop, undefined, sure)).toBe(90);
    expect(await uprightTurn(crop, undefined, sure)).toBe(90);
    expect(calls).toBe(1); // same crop = same answer, render and submit agree
    expect(await uprightTurn(crop, 180, sure)).toBe(180); // an explicit turn wins
    const other = await sharp({ create: { width: 40, height: 20, channels: 3, background: "#654321" } }).jpeg().toBuffer();
    expect(await uprightTurn(other, undefined, async () => ({ turn: 270 as const, confident: false }))).toBe(0);
    const third = await sharp({ create: { width: 40, height: 20, channels: 3, background: "#222222" } }).jpeg().toBuffer();
    expect(await uprightTurn(third, undefined, async () => { throw new Error("down"); })).toBe(0);
  });

  it("refuses a box too small to be cards", async () => {
    const photo = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#000" } }).jpeg().toBuffer();
    await expect(squareHit(photo, { x: 0, y: 0, w: 0.01, h: 0.5 })).rejects.toThrow(/too small/);
  });

  it("blurs packing slip areas so fine text can't be read", async () => {
    // black/white 2px stripes (like small print) on the right half
    const W = 800, H = 600;
    const raw = Buffer.alloc(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw.fill(x >= 400 && (y >> 1) % 2 ? 255 : 0, (y * W + x) * 3, (y * W + x) * 3 + 3);
    const photo = await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();
    const out = await blurAreas(photo, redactBoxes([{ x: 0.55, y: 0.2, w: 0.3, h: 0.5 }]));
    const { data } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    // inside the box neighbouring rows no longer flip black/white
    let jumps = 0;
    for (let y = 200; y < 400; y++) jumps += Math.abs(data[(y * W + 560) * 3] - data[((y + 1) * W + 560) * 3]);
    expect(jumps / 200).toBeLessThan(20);
    // outside the box the stripes are untouched
    let outside = 0;
    for (let y = 200; y < 400; y++) outside += Math.abs(data[(y * W + 410) * 3] - data[((y + 1) * W + 410) * 3]);
    expect(outside / 200).toBeGreaterThan(100);
  });

  it("ignores junk redact boxes and keeps at most 6", () => {
    expect(redactBoxes("x")).toEqual([]);
    expect(redactBoxes([null, { x: 0.1, y: 0.1, w: 0, h: 0.2 }])).toEqual([]);
    expect(redactBoxes(Array.from({ length: 9 }, () => ({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 })))).toHaveLength(6);
  });

  // Local preview with a real photo: MAILDAY_PREVIEW=/path/photo.jpg MAILDAY_BOX=x,y,w,h [MAILDAY_REDACT="x,y,w,h;..."] npx vitest run mailday-auto
  it.runIf(!!process.env.MAILDAY_PREVIEW && existsSync(process.env.MAILDAY_PREVIEW ?? ""))("preview", async () => {
    const small = await sharp(readFileSync(process.env.MAILDAY_PREVIEW!)).rotate().resize({ width: 1568, height: 1568, fit: "inside" }).jpeg().toBuffer();
    const [x, y, w, h] = (process.env.MAILDAY_BOX ?? "0.2,0.2,0.6,0.6").split(",").map(Number);
    const redact = (process.env.MAILDAY_REDACT ?? "").split(";").filter(Boolean).map((r) => { const [a, b, c, d] = r.split(",").map(Number); return { x: a, y: b, w: c, h: d }; });
    const out = await squareHit(small, { x, y, w, h }, redact);
    writeFileSync("/tmp/mailday-preview.webp", out.img1080);
    writeFileSync("/tmp/mailday-small.jpg", small);
  });
});
