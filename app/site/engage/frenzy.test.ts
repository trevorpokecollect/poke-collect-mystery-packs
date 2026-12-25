// Chase Frenzy bar (Trevor, Dec 23 2026): what the server sends, from the same SITE_BOX_HUNT the chases run on.
import { describe, expect, it } from "vitest";
import { frenzyView } from "./frenzy.server";

const ev = (id: string, packId: string, copyId: string, from: string, to: string, x: object = {}) => ({ id, packId, copyIds: [copyId], startsAt: from, endsAt: to, label: id, rounds: 1, bar: false, ...x });
const E8 = "2026-12-24T02:00:00.000Z", E9 = "2026-12-24T03:00:00.000Z", E10 = "2026-12-24T04:00:00.000Z";
const env = { SITE_BOX_HUNT: JSON.stringify([
  ev("chase-2026-12-23-latios", "grail", "slab", E8, E10),
  ev("chase-2026-12-23-charizard", "gold", "card", E8, E9),
  ev("chase-2026-12-23-legendary-treasures", "booster-box", "pack", E9, E10),
  ev("xmas-vault-hold", "grail", "held", "2027-01-30T00:00:00Z", "2027-01-31T00:00:00Z"),
  ev("box-hunt-2026-12-25", "booster-box", "box", "2026-12-26T00:00:00Z", "2026-12-26T04:00:00Z", { bar: undefined }),
]) };
const copy = (id: string, x: object = {}) => ({ id, name: id, kind: "card", image: "https://img.example/" + id + ".jpg", renderFront: null, status: "DRAFT", ownerId: null, ...x });
const db = (copies: object[], states: Record<string, string> = {}) => ({
  siteCopy: { findMany: async (q: { where: { id: { in: string[] } } }) => (copies as { id: string }[]).filter((c) => q.where.id.in.includes(c.id)) },
  appValue: { findMany: async (q: { where: { key: { in: string[] } } }) => q.where.key.in.flatMap((key) => { const id = key.replace("cardbit-site:spotlight:", ""), s = Object.entries(states).find(([k]) => id.startsWith(k)); return s ? [{ key, value: JSON.stringify({ id, status: s[1] }) }] : []; }) },
}) as never;
const all = [copy("slab", { kind: "slab", renderFront: "/r/latios/still.png" }), copy("card"), copy("pack", { kind: "sealed", image: "https://product-images.tcgplayer.com/fit-in/437x437/98549.jpg" }), copy("held"), copy("box")];

describe("Chase Frenzy bar", () => {
  it("lists only the night's chases, with their pack, window and picture", async () => {
    const v = (await frenzyView(db(all), new Date("2026-12-23T22:00:00Z"), env))!;
    expect([v.startsAt, v.endsAt]).toEqual([E8, E10]);
    expect(v.chases.map((c) => [c.label, c.packId, c.state])).toEqual([["chase-2026-12-23-latios", "grail", "soon"], ["chase-2026-12-23-charizard", "gold", "soon"], ["chase-2026-12-23-legendary-treasures", "booster-box", "soon"]]);
    expect(v.chases[0].image).toBe("/r/latios/still.webp");
    expect(v.chases[2].image).toMatch(/^\/api\/card-image\?cut=box&u=/);
    expect(JSON.stringify(v)).not.toMatch(/value|bits/i); // no card values on the bar
  });
  it("drops a chase that sold before it started, and marks a pulled one", async () => {
    const sold = all.map((c) => ((c as { id: string }).id === "card" ? copy("card", { status: "VAULTED", ownerId: "u1" }) : c));
    expect((await frenzyView(db(sold), new Date("2026-12-23T22:00:00Z"), env))!.chases).toHaveLength(2);
    const v = (await frenzyView(db(sold, { "chase-2026-12-23-charizard": "FOUND", "chase-2026-12-23-latios": "LIVE" }), new Date("2026-12-24T02:20:00Z"), env))!;
    expect(v.chases.map((c) => c.state)).toEqual(["live", "found", "soon"]);
    expect((await frenzyView(db(all, { "chase-2026-12-23-charizard": "SKIPPED" }), new Date("2026-12-24T02:20:00Z"), env))!.chases).toHaveLength(2);
  });
  it("runs again on Christmas Eve from that night's own chases, from 6 PM CT", async () => {
    const eve = { SITE_BOX_HUNT: env.SITE_BOX_HUNT.replaceAll("chase-2026-12-23-", "chase-2026-12-24-").replaceAll("2026-12-24T", "2026-12-25T") };
    expect(await frenzyView(db(all), new Date("2026-12-24T19:00:00Z"), eve)).toBeNull(); // 1 PM CT
    expect(await frenzyView(db(all), new Date("2026-12-24T23:59:59Z"), eve)).toBeNull(); // the bar starts at 6 PM CT
    const v = (await frenzyView(db(all), new Date("2026-12-25T00:00:00Z"), eve))!;
    expect([v.title, v.startsAt, v.endsAt, v.chases.length]).toEqual(["Chase Frenzy", "2026-12-25T02:00:00.000Z", "2026-12-25T04:00:00.000Z", 3]);
    expect(await frenzyView(db(all), new Date("2026-12-25T04:00:00Z"), eve)).toBeNull();
  });
  it("lists Saturday's seven chases, one every 2 hours, from 8 AM CT", async () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 26, 16 + h)).toISOString();
    const packs = ["collector", "collector", "collector", "chase", "collector", "chase", "collector"];
    const day = { SITE_BOX_HUNT: JSON.stringify([...JSON.parse(env.SITE_BOX_HUNT), ...packs.map((p, i) => ev(`chase-2026-12-26-${i}`, p, `s${i}`, at(i * 2), at(i * 2 + 2)))]) };
    const slabs = packs.map((_, i) => copy(`s${i}`, { kind: "slab" }));
    expect(await frenzyView(db(slabs), new Date("2026-12-26T13:59:59Z"), day)).toBeNull();
    const v = (await frenzyView(db(slabs, { "chase-2026-12-26-0": "FOUND", "chase-2026-12-26-1": "LIVE" }), new Date("2026-12-26T18:30:00Z"), day))!;
    expect([v.title, v.startsAt, v.endsAt]).toEqual(["New Chase Every 2 Hours", at(0), "2026-12-27T06:00:00.000Z"]);
    expect(v.chases.map((c) => [c.packId, c.state])).toEqual(packs.map((p, i) => [p, i === 0 ? "found" : i === 1 ? "live" : "soon"]));
    expect(await frenzyView(db(slabs), new Date("2026-12-27T06:00:00Z"), day)).toBeNull();
  });
  it("is gone after the last round, off by switch, and empty on other nights", async () => {
    expect(await frenzyView(db(all), new Date(E10), env)).toBeNull();
    expect(await frenzyView(db(all), new Date("2026-12-24T02:20:00Z"), { ...env, SITE_FRENZY_BAR: "off" })).toBeNull();
    expect(await frenzyView(db(all), new Date("2026-12-26T01:00:00Z"), env)).toBeNull();
    expect(await frenzyView(db(all), new Date("2026-12-24T02:20:00Z"), {})).toBeNull();
  });
});
