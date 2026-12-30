import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { loader, SHOP_HOME } from "../routes/$";

// Dec 30 2026: the Trade Market takes the Card Shop's place; old shop links open Buy From Cardbit there.
const get = (path: string) => loader({ request: new Request(`https://cardbit.com/${path}`), params: { "*": path }, context: {} } as never);
const saved = { site: process.env.CARDBIT_SITE, chat: process.env.SITE_CHAT };
afterEach(() => { for (const [k, v] of [["CARDBIT_SITE", saved.site], ["SITE_CHAT", saved.chat]] as const) if (v === undefined) delete process.env[k]; else process.env[k] = v; });

describe("the Card Shop moved into the Trade Market", () => {
  it("sends /shop to Buy From Cardbit, for now (302, so it can be undone)", async () => {
    process.env.CARDBIT_SITE = "on"; process.env.SITE_CHAT = "on";
    const r = await get("shop").catch((e: unknown) => e) as Response;
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe(SHOP_HOME);
  });
  it("keeps the anchor and the section id in step", () => {
    const js = readFileSync(new URL("../../public/site/js/cardbit-site-market.js", import.meta.url), "utf8");
    expect(js).toContain(`SHOP_ID = '${SHOP_HOME.split("#")[1]}'`);
  });
});
