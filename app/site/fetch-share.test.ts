// Shared GET requests on every page (Dec 8 2026 speed pass): identical account GETs that overlap share one response.
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { EARLY_STATE, appNavTags } from "./shell.server";

function page() {
  const script = [...appNavTags().matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("__cbShared"));
  if (!script) throw new Error("fetch share script missing");
  const calls: { url: string; method: string }[] = [];
  const pending: (() => void)[] = [];
  const realFetch = (input: string, init?: { method?: string }) => {
    calls.push({ url: input, method: init?.method || "GET" });
    const body = `{"n":${calls.length}}`;
    return new Promise((resolve) => pending.push(() => resolve(new Response(body))));
  };
  const window: Record<string, unknown> = { fetch: realFetch };
  runInNewContext(script, { window, location: { href: "https://cardbit.com/rewards", origin: "https://cardbit.com" }, URL, Response });
  const fetch = window.fetch as (u: string, o?: Record<string, unknown>) => Promise<Response>;
  const flush = () => { while (pending.length) pending.shift()!(); };
  return { fetch, calls, flush };
}

describe("shared account GETs", () => {
  it("two overlapping /api/rewards reads make one request and both get the body", async () => {
    const p = page();
    const a = p.fetch("/api/rewards", { credentials: "same-origin" });
    const b = p.fetch("/api/rewards", { cache: "no-store" });
    p.flush();
    expect(await (await a).json()).toEqual({ n: 1 });
    expect(await (await b).json()).toEqual({ n: 1 });
    expect(p.calls).toHaveLength(1);
  });

  it("a read after the first finished goes to the server again", async () => {
    const p = page();
    const a = p.fetch("/api/store/state");
    p.flush();
    await (await a).json();
    await new Promise((r) => setTimeout(r, 0));
    const b = p.fetch("/api/store/state");
    p.flush();
    expect(await (await b).json()).toEqual({ n: 2 });
  });

  it("a POST clears shared reads, and other URLs are never shared", async () => {
    const p = page();
    const a = p.fetch("/api/store/state");
    void p.fetch("/api/store/action", { method: "POST", body: "{}" });
    const b = p.fetch("/api/store/state");
    const c = p.fetch("/api/chat?room=main");
    const d = p.fetch("/api/chat?room=main");
    p.flush();
    await Promise.all([a, b, c, d]);
    expect(p.calls.map((x) => x.url)).toEqual(["/api/store/state", "/api/store/action", "/api/store/state", "/api/chat?room=main", "/api/chat?room=main"]);
  });

  it("an early state read from <head> is handed to the first identical GET, once", async () => {
    const p = page();
    (p.fetch as unknown as { early: (u: string) => void }).early("/api/store/state?packed=1");
    p.flush();
    await new Promise((r) => setTimeout(r, 0));
    const a = p.fetch("/api/store/state?packed=1", { credentials: "same-origin", cache: "no-store" });
    expect(await (await a).json()).toEqual({ n: 1 });
    const b = p.fetch("/api/store/state?packed=1");
    p.flush();
    expect(await (await b).json()).toEqual({ n: 2 });
    expect(p.calls).toHaveLength(2);
  });

  it("a POST drops an unused early read", async () => {
    const p = page();
    (p.fetch as unknown as { early: (u: string) => void }).early("/api/store/state?packed=1");
    void p.fetch("/api/store/action?packed=1", { method: "POST", body: "{}" });
    const a = p.fetch("/api/store/state?packed=1");
    p.flush();
    expect(await (await a).json()).toEqual({ n: 3 });
  });

  it("the <head> early state read (before stylesheets) is handed to store.js's first GET", async () => {
    const share = [...appNavTags().matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((x) => x.includes("__cbShared"))!;
    const early = EARLY_STATE.replace(/^<script>|<\/script>$/g, "");
    const calls: string[] = [];
    const realFetch = (u: string) => { calls.push(u); return Promise.resolve(new Response(`{"n":${calls.length}}`)); };
    const window: Record<string, unknown> = { fetch: realFetch };
    const ctx = { window, fetch: realFetch, location: { href: "https://cardbit.com/", origin: "https://cardbit.com" }, URL, Response, setTimeout: () => 0 };
    runInNewContext(early, ctx);
    runInNewContext(share, ctx);
    const f = window.fetch as (u: string, o?: Record<string, unknown>) => Promise<Response>;
    expect(await (await f("/api/store/state?packed=2", { cache: "no-store" })).json()).toEqual({ n: 1 });
    expect(await (await f("/api/store/state?packed=2")).json()).toEqual({ n: 2 });
    expect(calls).toEqual(["/api/store/state?packed=2", "/api/store/state?packed=2"]);
  });
});
