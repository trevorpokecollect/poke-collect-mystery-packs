import { describe, expect, it } from "vitest";
import { assertTurnstile, turnstileSiteKey } from "./turnstile.server";

const env = { SITE_TURNSTILE_SITE_KEY: "site", SITE_TURNSTILE_SECRET: "secret" } as unknown as NodeJS.ProcessEnv;
const reply = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("Turnstile bot check", () => {
  it("is skipped without keys, and needs Cloudflare's yes with keys", async () => {
    expect(turnstileSiteKey({} as NodeJS.ProcessEnv)).toBeNull();
    await expect(assertTurnstile(undefined, null, {} as NodeJS.ProcessEnv)).resolves.toBeUndefined();
    expect(turnstileSiteKey(env)).toBe("site");
    await expect(assertTurnstile("", "1.2.3.4", env, reply({ success: true }))).rejects.toMatchObject({ code: "bot_check" });
    await expect(assertTurnstile("tok", "1.2.3.4", env, reply({ success: true, action: "welcome-spin" }))).resolves.toBeUndefined();
    await expect(assertTurnstile("tok", "1.2.3.4", env, reply({ success: false }))).rejects.toMatchObject({ code: "bot_check" });
    await expect(assertTurnstile("tok", "1.2.3.4", env, reply({ success: true, action: "other" }))).rejects.toMatchObject({ code: "bot_check" });
    await expect(assertTurnstile("tok", null, env, (async () => { throw new Error("down"); }) as unknown as typeof fetch)).rejects.toMatchObject({ code: "bot_check" });
  });
});
