import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HAND_CUT, boxPicture, copyPicture, isHuntBox, isWholeBox, keyEdgeWhite, mayCut, productKind, tcgProductId } from "./box-cutout.server";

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
  it("keeps white artwork that runs to the product's edge, and still clears the background", () => {
    const w = 200, h = 200;
    const draw = () => {
      const data = new Uint8Array(w * h * 4).fill(255);
      // a tin 40..159 with an outline that has a 2 px gap on the left, and pure white artwork inside
      for (let y = 40; y < 160; y++) for (let x = 40; x < 160; x++) if ((x < 44 || x >= 156 || y < 44 || y >= 156) && !(x < 44 && y >= 90 && y < 92)) { const i = (y * w + x) * 4; data[i] = 20; data[i + 1] = 90; data[i + 2] = 200; }
      return data;
    };
    const alpha = (d: Uint8Array, x: number, y: number) => d[(y * w + x) * 4 + 3];
    const plain = draw(); keyEdgeWhite({ data: plain, width: w, height: h });
    expect(alpha(plain, 100, 100)).toBe(0); // the plain fill gets in through the gap
    const open = draw(), box = keyEdgeWhite({ data: open, width: w, height: h }, true)!;
    expect([alpha(open, 100, 100), alpha(open, 41, 60), alpha(open, 5, 5), alpha(open, 37, 60)]).toEqual([255, 255, 0, 0]);
    expect(box).toMatchObject({ left: 38, top: 38 });
  });
  it("rewrites only TCGplayer booster box pictures", () => {
    const u = "https://tcgplayer-cdn.tcgplayer.com/product/610931_in_1000x1000.jpg";
    expect(boxPicture(u, "sealed", "Booster Box")).toBe("/api/card-image?cut=box&v=3&u=" + encodeURIComponent(u));
    expect(boxPicture(u, "sealed", "Booster Pack")).toBe(u);
    expect(boxPicture(u, "card", null)).toBe(u);
    expect(boxPicture("https://example.com/x.jpg", "sealed", "Booster Box")).toBe("https://example.com/x.jpg");
  });
  it("keeps the Box Hunt bar for bundles, collections and special boxes, and the chase bar for a single pack", () => {
    const names = ["Pokemon Center Fukuoka Special Box", "30th Celebration Poster Collection", "Delta Reign Booster Bundle", "Delta Reign Elite Trainer Box", "Delta Reign Booster Box"];
    expect(names.map((n) => isHuntBox("sealed", null, n))).toEqual(names.map(() => true));
    expect([isHuntBox("sealed", "Booster Pack", "Base Set Unlimited"), isHuntBox("sealed", null, "Trick or Trade Collection Booster Pack"), isHuntBox("slab", null, "Charizard Box Topper")]).toEqual([false, false, false]);
  });
  it("treats ETBs and UPCs as whole boxes, with a hand-cut picture where the automatic cut eats white artwork", () => {
    const etb = "Prismatic Evolutions Pokemon Center Elite Trainer Box (Exclusive)", upc = "30th Celebration Ultra-Premium Collection [Day]";
    expect([etb, upc, "Delta Reign Booster Box"].map((n) => isWholeBox("sealed", null, n))).toEqual([true, true, true]);
    expect([isWholeBox("sealed", null, "Delta Reign Booster Pack"), isWholeBox("card", null, etb)]).toEqual([false, false]);
    const u = "https://product-images.tcgplayer.com/fit-in/1000x1000/593324.jpg";
    expect(boxPicture(u, "sealed", null, etb)).toBe("/api/card-image?cut=box&v=2&u=" + encodeURIComponent(u));
    for (const id of HAND_CUT) expect(existsSync(new URL(`../../../public/site/img/sealed/${id}.webp`, import.meta.url)), id).toBe(true);
  });
  it("copyPicture: a pulled box in lists (profile, trades, binders) is cut out; cards unchanged", () => {
    const u = "https://tcgplayer-cdn.tcgplayer.com/product/624679_in_1000x1000.jpg";
    const cut = "/api/card-image?cut=box&v=3&u=" + encodeURIComponent(u);
    expect(copyPicture({ image: null, photos: [u], kind: "sealed", sealedType: null, name: "Destined Rivals Booster Box" })).toBe(cut);
    expect(copyPicture({ image: u, photos: [], kind: "sealed", sealedType: "Booster Box", name: "x" })).toBe(cut);
    expect(copyPicture({ image: u, photos: [], kind: "card", sealedType: null, name: "Lillie" })).toBe(u);
    expect(copyPicture({ image: u, photos: ["https://example.com/slab.jpg"], kind: "slab", sealedType: null, name: "Booster Box" })).toBe(u);
  });
  it("never cuts a listed card, and only cuts a browser's guess when the product is sealed", async () => {
    const rows = [{ tcgplayerId: 642289, kind: "card" }, { tcgplayerId: 624679, kind: "sealed" }];
    const db = { siteCopy: { findFirst: async ({ where }: { where: Record<string, unknown> }) => {
      const id = (where.OR as Array<{ tcgplayerId?: number }>)[0].tcgplayerId;
      return rows.find((r) => r.tcgplayerId === id && (!where.kind || r.kind === where.kind)) ?? null;
    } } };
    expect(tcgProductId("/fit-in/1000x1000/642289.jpg")).toBe("642289");
    expect(tcgProductId("/product/624679_in_1000x1000.jpg")).toBe("624679");
    const card = await productKind(db, "642289"), box = await productKind(db, "624679"), unknown = await productKind(db, "1");
    expect([card, box, unknown]).toEqual(["card", "sealed", null]);
    expect([mayCut(card, true), mayCut(card, false)]).toEqual([false, false]);
    expect([mayCut(box, true), mayCut(box, false)]).toEqual([true, true]);
    expect([mayCut(unknown, true), mayCut(unknown, false)]).toEqual([false, true]);
  });
});
