// GET /healthz -> 200 "ok" once this copy of the server is listening (Dec 12 2026 bug sweep).
// For a Railway healthcheck on app-site: without one, each deploy sent visitors to copies that were still starting
// ("connection refused" 502s on /api/store/state and /checkout/cardbits/step during the 03:44 UTC deploy).
// No database call, so a slow query never marks a healthy copy as down.
export function loader() {
  return new Response("ok", { status: 200, headers: { "content-type": "text/plain", "cache-control": "no-store" } });
}
