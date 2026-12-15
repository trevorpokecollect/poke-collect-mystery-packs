// Home first load (Dec 14 2026): extras load after the store first draws.
import { describe, expect, it } from "vitest";
import { lateScripts } from "./shell.server";

describe("late extras", () => {
  const page = `<head><script src="/site/js/cardbit-site-store.js?v=1" defer></script><script src="/site/js/cardbit-site-chat.js?v=2" defer></script><script src="/site/js/cardbit-site-help.js?v=3" data-x="y" defer></script></head><body></body>`;
  it("parks the extras and keeps the store script as it was", () => {
    const out = lateScripts(page, {} as NodeJS.ProcessEnv);
    expect(out).toContain('<script src="/site/js/cardbit-site-store.js?v=1" defer></script>');
    expect(out).toContain('<script type="cb/late" data-late-src="/site/js/cardbit-site-chat.js?v=2"></script>');
    expect(out).toContain('<script type="cb/late" data-late-src="/site/js/cardbit-site-help.js?v=3" data-x="y"></script>');
    expect(out).toMatch(/cardbit:storefront-rendered[\s\S]*<\/body>/);
  });
  it("SITE_LATE_SCRIPTS=off keeps the page unchanged", () => {
    expect(lateScripts(page, { SITE_LATE_SCRIPTS: "off" } as NodeJS.ProcessEnv)).toBe(page);
  });
});
