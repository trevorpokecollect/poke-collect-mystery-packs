// HTTP server for cardbit.com (cardbit-mystery-packs / site / app-site only; started by scripts/start-cardbit-site.sh).
// Same as `react-router-serve build/server/index.js` (compression, static files, React Router handler) with one
// change: static files requested with a ?v=<content hash> query (every /site/ asset URL the pages build) are
// cached by browsers for a year, since a new file always gets a new URL. Unversioned files keep a 1-hour cache.
// react-router-serve serves build/client with max-age=0, so every visit re-checked every image and font, and
// Railway's CDN (Edge settings on app-site) could not keep them. Pages and API responses set their own headers.
import cluster from "node:cluster";
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import express from "express";
import compression from "compression";
import morgan from "morgan";
import { createRequestHandler } from "@react-router/express";

const YEAR = "public, max-age=31536000, immutable";
const HOUR = "public, max-age=3600";

export function staticCacheHeader(query) {
  return query && typeof query.v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(query.v) ? YEAR : HOUR;
}

/** One stylesheet made of many (Dec 14 2026 speed pass): the page shell (app/site/shell.server.ts cssBundle) turns a run
 * of 26 render-blocking /site/ stylesheets into one link, /site/assets/cb-bundle.css?f=css/a,assets/b,...&v=<hash of
 * their versions>. This joins those files from public/site in order. Only plain names in css/ or assets/; served
 * from /site/assets/ so the fonts' relative url()s still resolve. Exported for tests. */
const bundleMemo = new Map();
export function cssBundle(f, root = "public") {
  if (typeof f !== "string" || f.length > 4000) return null;
  const memo = bundleMemo.get(f);
  if (memo !== undefined) return memo;
  const items = f.split(",");
  if (!items.length || items.length > 80 || !items.every((i) => /^(css|assets)\/[a-z0-9][a-z0-9-]{0,80}$/.test(i))) return null;
  let out = "";
  try {
    for (const i of items) out += `/* ${i}.css */\n` + fs.readFileSync(path.join(root, "site", i + ".css"), "utf8") + "\n";
  } catch {
    return null;
  }
  if (bundleMemo.size > 40) bundleMemo.clear();
  bundleMemo.set(f, out);
  return out;
}

export function createApp(build, buildModule) {
  const app = express();
  app.disable("x-powered-by");
  app.use(compression());
  const setHeaders = (res) => res.setHeader("Cache-Control", staticCacheHeader(res.req?.query));
  app.get("/site/assets/cb-bundle.css", (req, res, next) => {
    const css = cssBundle(req.query?.f);
    if (css == null) return next();
    res.setHeader("Content-Type", "text/css; charset=utf-8");
    res.setHeader("Cache-Control", staticCacheHeader(req.query));
    res.send(css);
  });
  app.use(path.posix.join(build.publicPath, "assets"), express.static(path.join(build.assetsBuildDirectory, "assets"), { immutable: true, maxAge: "1y" }));
  app.use(build.publicPath, express.static(build.assetsBuildDirectory, { cacheControl: false, setHeaders }));
  app.use(express.static("public", { cacheControl: false, setHeaders }));
  app.use(morgan("tiny"));
  app.all("*", createRequestHandler({ build: buildModule, mode: process.env.NODE_ENV }));
  return app;
}

/** SITE_WORKERS: Node processes per copy of the site (default 1). Node runs page code on one CPU core, so a
 * copy with many vCPUs serves more visitors with a few workers. Each worker has its own database pool
 * (DATABASE_URL connection_limit), so keep workers x copies x connection_limit under the database's limit
 * unless DATABASE_URL points at the PgBouncer pooler. Exported for tests. */
export function workerCount(env = process.env) {
  const n = Number.parseInt(String(env.SITE_WORKERS ?? ""), 10);
  return Number.isFinite(n) && n > 1 ? Math.min(n, 16) : 1;
}

const isMain = import.meta.url === url.pathToFileURL(process.argv[1] || "").href;
const workers = workerCount();
if (isMain && workers > 1 && cluster.isPrimary) {
  console.log(`[cardbit-site-serve] starting ${workers} workers`);
  for (let i = 0; i < workers; i++) cluster.fork();
  let stopping = false;
  cluster.on("exit", (worker, code, signal) => {
    if (stopping) return;
    console.error(`[cardbit-site-serve] worker ${worker.process.pid} exited (${signal || code}); starting a new one`);
    setTimeout(() => cluster.fork(), 1000);
  });
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => {
    stopping = true;
    for (const w of Object.values(cluster.workers ?? {})) w?.process.kill(signal);
  });
} else if (isMain) {
  const buildPath = path.resolve(process.argv[2] || "build/server/index.js");
  const buildModule = await import(url.pathToFileURL(buildPath).href);
  const port = Number(process.env.PORT) || 3000;
  const server = process.env.HOST ? createApp(buildModule, buildModule).listen(port, process.env.HOST) : createApp(buildModule, buildModule).listen(port);
  server.on("listening", () => console.log(`[cardbit-site-serve] http://localhost:${port}`));
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => server.close(console.error));
}
