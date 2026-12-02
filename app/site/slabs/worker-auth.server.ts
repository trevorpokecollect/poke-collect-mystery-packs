// Render worker auth: Bearer SLAB_RENDER_WORKER_TOKEN (32+ chars) and only on the cardbit.com site.
import { createHash, timingSafeEqual } from "node:crypto";

export function workerAuthorized(request: Request, env: NodeJS.ProcessEnv = process.env) {
  const key = env.SLAB_RENDER_WORKER_TOKEN;
  if (env.CARDBIT_SITE !== "on" || !key || key.length < 32) return false;
  const hash = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(hash(request.headers.get("authorization") || ""), hash("Bearer " + key));
}
