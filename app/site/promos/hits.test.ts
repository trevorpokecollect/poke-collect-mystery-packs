import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { SHIPPED_HITS, hitImage, shortCardName, type ShippedHit } from "./hits";
import { hitsPage, loadHitTiles } from "./hits.server";
import { siteFooter } from "../pages.server";

describe("shipped hits", () => {
  it("image ?v= matches each file's sha256 prefix", () => {
    for (const h of SHIPPED_HITS)
      for (const size of [480, 1080] as const) {
        const [path, v] = hitImage(h, size).split("?v=");
        const hash = createHash("sha256").update(readFileSync(`public${path}`)).digest("hex").slice(0, 10);
        expect(v, path).toBe(hash);
      }
  });

  it("shortens card titles", () => {
    expect(shortCardName("Charizard ex - 183/165 · Holofoil (SV: Scarlet & Violet 151)")).toBe("Charizard ex - 183/165");
  });

  it("shows delivered shipments only, newest first, with usernames", async () => {
    const list: ShippedHit[] = [
      { shipmentId: "a0000000aaaaaaaa", v480: "x", v1080: "y", alt: "A" },
      { shipmentId: "b0000000bbbbbbbb", v480: "x", v1080: "y", alt: "B" },
      { shipmentId: "c0000000cccccccc", v480: "x", v1080: "y", alt: "C" },
    ];
    const findMany = vi.fn().mockResolvedValue([
      { id: "a0000000aaaaaaaa", customerId: "u1", deliveredAt: new Date("2026-12-12T18:00:00Z"), shippedAt: null, updatedAt: new Date(), items: [{ title: "Gyarados 006/102 · Holofoil (Base Set)" }] },
      { id: "b0000000bbbbbbbb", customerId: "u2", deliveredAt: new Date("2026-12-13T16:00:00Z"), shippedAt: null, updatedAt: new Date(), items: [{ title: "Arceus VSTAR 123/172 · Holofoil" }, { title: "Pikachu <b>" }] },
    ]);
    const db = { siteShipment: { findMany }, siteCustomer: { findMany: vi.fn().mockResolvedValue([{ id: "u2", username: "Rip<Kid>" }]) } } as any;
    const collectors = vi.fn().mockResolvedValue(new Map([["u1", { name: "GyaradosGuy", iconId: "bolt", color: "mint", tier: "pro", ring: null, profile: "/collector/gyar-1" }]]));
    const tiles = await loadHitTiles(db, list, Date.now(), collectors);
    expect(collectors.mock.calls[0][1]).toEqual(["u1", "u2"]);
    expect(findMany.mock.calls[0][0].where.status).toBe("DELIVERED");
    expect(tiles.map((t) => t.hit.alt)).toEqual(["B", "A"]);
    expect(tiles[0].username).toBe("Rip<Kid>");
    expect(tiles[1].username).toMatch(/^Collector [0-9A-F]{4}$/);
    const html = hitsPage(tiles);
    expect(html).toContain("Rip&lt;Kid&gt;");
    expect(html).toContain("Pikachu &lt;b&gt;");
    expect(html).not.toContain("Rip<Kid>");
    // public profile: linked chip with name + View Profile; private: name only, no link
    expect(html).toContain('href="/collector/gyar-1"');
    expect(html).toContain("GyaradosGuy");
    expect(html).toContain("View Profile");
    expect(html).toContain('data-tier="pro"');
    expect(html.match(/class="cbh-who"/g)?.length).toBe(2);
    expect(html.match(/<a class="cbh-who"/g)?.length).toBe(1);
  });

  it("shows the empty state when nothing loads", async () => {
    const db = { siteShipment: { findMany: vi.fn().mockRejectedValue(new Error("down")) } } as any;
    const tiles = await loadHitTiles(db, [{ shipmentId: "z", v480: "", v1080: "", alt: "" }], Date.now(), async () => new Map());
    expect(tiles).toEqual([]);
    expect(hitsPage(tiles)).toContain("First Hits Landing Soon");
  });
  it("is linked from both footers and the Cards menu (phone tab + desktop header), Dec 14 2026", () => {
    expect(siteFooter()).toContain('<a href="/verified-shuffle">Verified Shuffle</a><a href="/hits">Shipped Hits</a>');
    const store = readFileSync("public/site/assets/cardbit-storefront.js", "utf8");
    expect(store).toContain('<a href="/verified-shuffle">Verified Shuffle</a><a href="/hits">Shipped Hits</a>');
    const nav = readFileSync("public/site/js/cardbit-site-appnav.js", "utf8");
    expect(nav).toContain("SVG_ROW('hits', I_HITS, 'Shipped Hits'");
  });
});
