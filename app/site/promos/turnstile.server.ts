// Bot check before the free Welcome Pack spin (Trevor, Dec 5 2026: "set something up ... to prevent bots").
// Cloudflare Turnstile: the spin window runs the (usually invisible) check and sends its token with "welcome-open";
// the server confirms it with Cloudflare before anything is opened.
//   SITE_TURNSTILE_SITE_KEY  public key (Cloudflare → Turnstile → cardbit.com widget)
//   SITE_TURNSTILE_SECRET    secret key
// Without both keys the check is skipped (local dev, tests). Cloudflare outage: refused, the shopper can retry.

export function turnstileSiteKey(env: NodeJS.ProcessEnv = process.env): string | null {
  const k = (env.SITE_TURNSTILE_SITE_KEY || "").trim();
  return k && (env.SITE_TURNSTILE_SECRET || "").trim() ? k : null;
}

export class TurnstileFailed extends Error {
  code = "bot_check";
  constructor(message = "We Couldn’t Confirm You’re Not a Bot. Try the Spin Again.") {
    super(message);
    this.name = "TurnstileFailed";
  }
}

/** Throws TurnstileFailed unless Cloudflare confirms the token. No-op when Turnstile isn't configured. */
export async function assertTurnstile(token: unknown, ip: string | null, env: NodeJS.ProcessEnv = process.env, fetcher: typeof fetch = fetch) {
  const secret = (env.SITE_TURNSTILE_SECRET || "").trim();
  if (!secret || !turnstileSiteKey(env)) return;
  if (typeof token !== "string" || !token || token.length > 4096) throw new TurnstileFailed();
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set("remoteip", ip);
  let ok = false;
  try {
    const res = await fetcher("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body, signal: AbortSignal.timeout(8000) });
    const data = (await res.json().catch(() => ({}))) as { success?: boolean; action?: string; hostname?: string; "error-codes"?: string[] };
    ok = res.ok && data.success === true && (!data.action || data.action === "welcome-spin");
    if (!ok) console.warn(`[welcome-turnstile] refused status=${res.status} codes=${(data["error-codes"] ?? []).join(",") || "-"} action=${data.action ?? "-"} host=${data.hostname ?? "-"}`);
  } catch {
    ok = false;
  }
  if (!ok) throw new TurnstileFailed();
}
