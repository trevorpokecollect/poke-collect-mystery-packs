import { describe, expect, it } from "vitest";
import { boxPicture } from "./box-cutout.server";
import { allowedKinds, boosterOnly, kindOk } from "./restock.server";
import { isBigSealed, isBoosterPackType, sealedOz } from "./sealed";

const madness = { itemKinds: ["card", "slab", "booster", "product"] }, boosters = { itemKinds: ["booster"] }, all = { itemKinds: ["card", "slab", "sealed"] };
const sealed = (sealedType: string, name = "Surging Sparks") => ({ kind: "sealed", sealedType, name });

describe("sealed products", () => {
  it("Monday Madness takes booster packs and small products, never a booster box, display, case or lot", () => {
    for (const t of ["Booster Pack", "Sleeved Booster Pack", "Booster Bundle", "Elite Trainer Box", "Pokemon Center Elite Trainer Box", "Mini Tin", "Tin", "3-Pack Blister", "Collection Box", "ex Box", "Ultra-Premium Collection"]) expect([t, kindOk(madness, sealed(t))]).toEqual([t, true]);
    for (const t of ["Booster Box", "Booster Box Case", "Half Booster Box", "Mini Tin Display", "Booster Bundle Display", "Case", "Lot"]) expect([t, kindOk(madness, sealed(t))]).toEqual([t, false]);
    // The type can be left vague: the name decides too.
    expect(kindOk(madness, sealed("Sealed", "Aura Seeker Booster Box"))).toBe(false);
    expect(isBigSealed({ sealedType: "Elite Trainer Box", name: "151 Elite Trainer Box" })).toBe(false);
    expect(allowedKinds(madness)).toEqual(["card", "slab", "sealed"]);
    expect(boosterOnly(madness)).toBe(false);
  });
  it("the Booster Mystery Box still takes booster packs only, and a box for everything takes everything", () => {
    expect(boosterOnly(boosters)).toBe(true);
    expect([kindOk(boosters, sealed("Booster Pack")), kindOk(boosters, sealed("Booster Bundle")), kindOk(all, sealed("Booster Box")), kindOk({ itemKinds: ["card"] }, sealed("Tin"))]).toEqual([true, false, true, false]);
    expect(isBoosterPackType("Booster Bundle")).toBe(false);
  });
  it("cuts every product but a single pack out of its white square, and weighs big boxes as big boxes", () => {
    const image = "https://product-images.tcgplayer.com/fit-in/400x400/565630.jpg";
    for (const t of ["Booster Bundle", "Tin", "Elite Trainer Box", "Booster Box"]) expect(boxPicture(image, "sealed", t, "x")).toMatch(/^\/api\/card-image\?cut=box&v=3&u=/);
    for (const [kind, t] of [["sealed", "Booster Pack"], ["sealed", null], ["card", "Tin"]] as const) expect(boxPicture(image, kind, t, "x")).toBe(image);
    expect([sealedOz({ sealedType: "Elite Trainer Box" }), sealedOz({ sealedType: "Tin" }), sealedOz({ sealedType: "Ultra-Premium Collection" })]).toEqual([36, 16, 80]);
  });
});
