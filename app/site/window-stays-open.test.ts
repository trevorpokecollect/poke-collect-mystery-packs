import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Dec 24 2026: the page's background refresh (every 30 seconds on a pack page, and on coming back to the tab) redrew the store while the
// Buy Cardbits window was open. The window is drawn inside the store, so it vanished mid-payment and the page couldn't scroll.
const js = readFileSync(new URL("../../public/site/assets/cardbit-storefront.js", import.meta.url), "utf8");
const body = (name: string) => {
  const start = js.indexOf(`async function ${name}(`);
  expect(start, name).toBeGreaterThan(0);
  return js.slice(start, js.indexOf("render();", start));
};

describe("an open window outlives the page's background refresh", () => {
  it("counts windows other scripts draw in the store, not only the store's own", () => {
    expect(js).toContain("const otherWindow = () => [...(root?.querySelectorAll('dialog[open]')||[])].some(d => d!==dialog);");
    expect(js).toContain("const windowOpen = () => !!dialog || otherWindow();");
  });
  it.each(["refreshFixture", "syncCollectorState"])("%s checks before it reads the shop and again before it redraws", (name) => {
    const code = body(name), read = code.indexOf("CardbitStore.state()");
    expect(code.slice(0, read)).toContain("windowOpen()");
    expect(code.slice(read)).toContain("windowOpen()");
  });
  // After the saved first draw of a page, and 0.3 seconds after a payment (it wiped the Cardbits Added window).
  it("a full refresh keeps the new state and redraws once the window closes", () => {
    const start = js.lastIndexOf("async function refresh(){"), code = js.slice(start, js.indexOf("\n  }", start));
    expect(code).toContain("if(shown&&otherWindow()){redrawOnceClosed();return;}");
    expect(code.indexOf("redrawOnceClosed()")).toBeLessThan(code.indexOf("render();"));
  });
});
