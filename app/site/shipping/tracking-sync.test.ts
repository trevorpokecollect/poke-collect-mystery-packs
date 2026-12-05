import { describe, expect, it, vi } from "vitest";
import { ensureShippoWebhook, shippoWebhookUrl } from "./tracking-sync.server";

const env = { SHIPPO_WEBHOOK_TOKEN: "tok&1", SITE_ORIGIN: "https://cardbit.com/" } as any;
const url = "https://cardbit.com/site/webhooks/shippo?token=tok%261";

describe("Shippo webhook upkeep", () => {
  it("builds the webhook URL only when the token and an https origin are set", () => {
    expect(shippoWebhookUrl(env)).toBe(url);
    expect(shippoWebhookUrl({ SITE_ORIGIN: "https://cardbit.com" } as any)).toBeNull();
    expect(shippoWebhookUrl({ SHIPPO_WEBHOOK_TOKEN: "x", SITE_ORIGIN: "http://x" } as any)).toBeNull();
  });
  it("adds the live track_updated webhook when it is missing", async () => {
    const client = { test: false, listWebhooks: vi.fn(async () => [{ url, event: "track_updated", is_test: true }]), createWebhook: vi.fn(async () => ({ object_id: "w1" })) };
    expect(await ensureShippoWebhook(env, client as any)).toEqual({ ok: true, created: true, id: "w1", isTest: false });
    expect(client.createWebhook).toHaveBeenCalledWith(url, "track_updated", false);
  });
  it("leaves an existing matching webhook alone", async () => {
    const client = { test: false, listWebhooks: vi.fn(async () => [{ object_id: "w0", url, event: "track_updated", is_test: false, active: true }]), createWebhook: vi.fn() };
    expect(await ensureShippoWebhook(env, client as any)).toMatchObject({ ok: true, created: false, id: "w0" });
    expect(client.createWebhook).not.toHaveBeenCalled();
  });
  it("does nothing without keys", async () => {
    expect(await ensureShippoWebhook({} as any, null)).toEqual({ ok: false, reason: "not_configured" });
  });
});
