import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

// My Account + My Vault must never present a sold-back copy as held (Trevor, Nov 30 2026).
function pages(state: Record<string, unknown>) {
  const sandbox: Record<string, any> = {};
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  for (const f of ["cardbit-collector-rules.js", "cardbit-collector-pages.js"]) {
    runInNewContext(readFileSync(`public/site/assets/${f}`, "utf8"), sandbox);
  }
  const window = sandbox;
  const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const ctx = {
    esc, enc: encodeURIComponent,
    link: (to: string, html: string, cls = "") => `<a href="#${to}" class="${cls}">${html}</a>`,
    btn: (a: string, text: string) => `<button data-action="${a}">${text}</button>`,
    art: (c: any) => `<img alt="${esc(c.name)}">`, icon: () => "", cardTile: (c: any, to: string) => `<a class="tile" href="#${to}">${esc(c.name)}</a>`,
    empty: (t: string, s: string, cta = "", to = "") => `<div class="empty"><h2>${t}</h2><p>${s}</p>${cta ? `<a href="#${to}">${cta}</a>` : ""}</div>`,
    sectionHd: (t: string) => `<h2>${t}</h2>`, skin: () => ({ hue: 0, slug: "x", name: "Gold" }), wrapper: () => "w.webp",
    packTitle: () => "Gold Edition", plural: (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`, date: () => "Nov 30, 2026",
    state: () => state, root: () => ({ querySelector: () => null }), vaultStatusIcon: () => "",
  };
  return window.CardbitCollectorPages.create(ctx);
}
const card = (id: string, status: string) => ({ id, name: `Card ${id}`, status, openingId: "o1" });
const account = { id: "c1", name: "Trevor" };

describe("held-only vault views", () => {
  it("shows the sold-back state, not the card, when the latest opening was sold back", () => {
    const sold = card("k1", "returned");
    const html = pages({ account, binder: [], shipments: [], openings: [{ id: "o1", packId: "gold", at: "x", cards: [sold] }],
      history: [{ id: "h1", kind: "BUYBACK", delta: 1240, ref: "k1" }] }).dashboard();
    expect(html).toContain("Latest Opening");
    expect(html).toContain("Sold Back This Opening for 1,240 Cardbits");
    expect(html).not.toContain("View in My Vault");
    expect(html).not.toContain('alt="Card k1"');
    expect(html).toContain('href="#openings/o1"');
  });

  it("features only the held copies from a partly sold opening", () => {
    const html = pages({ account, binder: [card("k2", "held")], shipments: [], history: [],
      openings: [{ id: "o1", packId: "booster", at: "x", cards: [card("k1", "returned"), card("k2", "held")] }] }).dashboard();
    expect(html).toContain("Latest Additions");
    expect(html).toContain("1 card From This Opening Is in Your Vault. 1 card Sold Back.");
    expect(html).toContain('alt="Card k2"');
    expect(html).not.toContain('alt="Card k1"');
  });

  it("vault/opening never lists a sold-back copy", () => {
    const st = { account, binder: [], shipments: [], history: [], openings: [{ id: "o1", packId: "gold", at: "x", cards: [card("k1", "returned")] }] };
    const html = pages(st).vault("opening", "o1");
    expect(html).not.toContain("Card k1");
    expect(html).toContain("No Cards From This Opening in Your Vault");
    expect(html).toContain('href="#openings/o1"');
  });
});
