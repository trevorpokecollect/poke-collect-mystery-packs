import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Dec 6 2026: a single-escaped regex (/\bCardbitApp\//) inside the PAY_IN_PAGE template literal rendered as
// "/<backspace>CardbitApp//.test(...)", a syntax error that killed the whole Join script, so every Join fell back
// to the plain form post and Stripe's hosted Checkout. Render the template and make sure its scripts parse.
function renderPayInPage() {
  const src = readFileSync(new URL("../routes/pass.tsx", import.meta.url), "utf8");
  const head = "const PAY_IN_PAGE = ";
  const body = src.slice(src.indexOf(head) + head.length);
  let i = 1;
  let depth = 0;
  for (; i < body.length; i++) {
    const c = body[i];
    if (c === "\\") { i++; continue; }
    if (c === "$" && body[i + 1] === "{") { depth++; i++; continue; }
    if (c === "}" && depth) { depth--; continue; }
    if (c === "`" && !depth) break;
  }
  return new Function("SITE_PAY_V", `return ${body.slice(0, i + 1)}`)("test") as string;
}

describe("Pack Pass in-page checkout script", () => {
  it("renders inline scripts that parse", () => {
    const html = renderPayInPage();
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    expect(scripts.length).toBeGreaterThan(0);
    for (const s of scripts) expect(() => new Function(s)).not.toThrow();
    expect(html).toContain("/\\bCardbitApp\\//.test(navigator.userAgent)");
  });
});
