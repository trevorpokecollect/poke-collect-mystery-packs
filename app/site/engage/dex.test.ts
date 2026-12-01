import { describe, expect, it } from "vitest";
import { speciesOf, speciesName, COLLECTIONS } from "./dex.server";

describe("Pokédex species from card names", () => {
  it("finds the species in common card names", () => {
    expect(speciesOf("Charizard ex")).toEqual([6]);
    expect(speciesOf("Dark Charizard")).toEqual([6]);
    expect(speciesOf("Misty's Psyduck")).toEqual([54]);
    expect(speciesOf("Team Rocket's Mewtwo ex")).toEqual([150]);
    expect(speciesOf("Mew ex")).toEqual([151]);
    expect(speciesOf("Alolan Vulpix VSTAR")).toEqual([37]);
    expect(speciesOf("Pikachu & Zekrom-GX")).toEqual([25, 644]);
    expect(speciesOf("Mr. Mime")).toEqual([122]);
    expect(speciesOf("Mime Jr.")).toEqual([439]);
    expect(speciesOf("Porygon-Z")).toEqual([474]);
    expect(speciesOf("Ho-Oh EX")).toEqual([250]);
    expect(speciesOf("Farfetch'd")).toEqual([83]);
    expect(speciesOf("Nidoran ♀")).toEqual([29]);
    expect(speciesOf("Nidoran♂")).toEqual([32]);
    expect(speciesOf("Flabébé")).toEqual([669]);
    expect(speciesOf("Tapu Koko GX")).toEqual([785]);
    expect(speciesOf("Radiant Greninja")).toEqual([658]);
  });
  it("ignores Trainers and Energy", () => {
    expect(speciesOf("Professor's Research")).toEqual([]);
    expect(speciesOf("Lightning Energy")).toEqual([]);
    expect(speciesOf("Eevee Bag")).toEqual([]);
    expect(speciesOf("Boss's Orders")).toEqual([]);
  });
  it("names every themed collection member", () => {
    for (const c of COLLECTIONS) for (const d of c.dex) expect(speciesName(d)).not.toBe("");
    expect(COLLECTIONS.find((c) => c.id === "eeveelutions")!.dex.map(speciesName)).toContain("Sylveon");
  });
});
