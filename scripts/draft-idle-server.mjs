// Placeholder for a forked copy of the cardbit.com environment that has not been switched into draft mode yet
// (Trevor, Dec 14 2026: stop the Railway "deploy failed" emails from draft copies).
// It touches nothing: no database, no keys, no outgoing calls. /healthz answers 200 so Railway marks the deploy
// healthy; every other path says the copy is not switched on. Set CARDBIT_DRAFT_SITE=on to run the real draft.
import { createServer } from "node:http";

const port = Number(process.env.PORT) || 3000;
const env = process.env.RAILWAY_ENVIRONMENT_NAME || "unknown";

createServer((req, res) => {
  if (req.url === "/healthz" || req.url?.startsWith("/healthz?")) {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("idle: draft copy not switched on");
    return;
  }
  res.writeHead(503, { "content-type": "text/plain", "cache-control": "no-store" });
  res.end("This copy of cardbit.com is idle. Set CARDBIT_DRAFT_SITE=on to run it as a draft site.");
}).listen(port, () => {
  console.log(`Idle placeholder in ${env} on port ${port} (CARDBIT_DRAFT_SITE is not on; nothing else runs).`);
});
