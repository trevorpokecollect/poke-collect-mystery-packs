// Light phone copy of a slab's 360° video (Trevor, Dec 21 2026: "Clicking on a slab on mobile takes a very long time to
// load the 360 spin"). The worker's stacked-alpha MP4 is 2-5 MB; phones play the same 720 px video re-encoded to about
// 1 MB. Made once per render, in the background, one at a time on one low-priority thread, and kept in videoLite.
// Without ffmpeg (or before a copy is made) pages simply keep using the full video.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PrismaClient } from "@prisma/client";

const ENCODE_MS = 60_000;

/** liteSize 0 marks a render whose light copy failed or came out no smaller: it isn't tried again. */
export const LITE_NONE = 0;

export class NoEncoder extends Error {}

export type Encode = (video: Uint8Array) => Promise<Uint8Array>;

function run(cmd: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"], timeout: ENCODE_MS, killSignal: "SIGKILL" });
    let err = "";
    p.stderr.on("data", (d) => { err = (err + d).slice(-500); });
    p.on("error", (e) => reject((e as NodeJS.ErrnoException).code === "ENOENT" ? new NoEncoder(`${cmd} is not installed`) : e));
    p.on("close", (code) => (code === 0 ? resolve() : reject(code === 127 ? new NoEncoder(err) : new Error(err || `ffmpeg exited ${code}`))));
  });
}

/** Same size and length, H.264, index at the front so it starts playing while it downloads. */
export const encodeLite: Encode = async (video) => {
  const dir = await mkdtemp(join(tmpdir(), "slab-lite-"));
  try {
    const src = join(dir, "in.mp4"), out = join(dir, "out.mp4");
    await writeFile(src, video);
    await run("nice", ["-n", "19", "ffmpeg", "-v", "error", "-y", "-threads", "1", "-i", src, "-an", "-c:v", "libx264", "-threads", "1", "-preset", "medium",
      "-crf", "28", "-pix_fmt", "yuv420p", "-profile:v", "high", "-g", "60", "-bf", "0", "-movflags", "+faststart", out]);
    return new Uint8Array(await readFile(out));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

/** Makes missing light copies, newest renders first, until the limit or the time budget is used up. */
export async function makeLites(db: PrismaClient, opts: { encode?: Encode; limit?: number; budgetMs?: number } = {}) {
  const encode = opts.encode ?? encodeLite, end = Date.now() + (opts.budgetMs ?? 45_000);
  const rows = await db.siteSlabRender.findMany({
    where: { liteSize: null, videoSize: { not: null }, alphaSize: { not: null } },
    select: { id: true, version: true }, orderBy: { doneAt: { sort: "desc", nulls: "last" } }, take: opts.limit ?? 10,
  });
  let made = 0, failed = 0;
  for (const r of rows) {
    if (Date.now() >= end) break;
    const full = await db.siteSlabRender.findUnique({ where: { id: r.id }, select: { version: true, videoAlpha: true, doneAt: true } });
    if (!full?.videoAlpha) continue;
    let lite: Uint8Array | null = null;
    try {
      const out = await encode(full.videoAlpha);
      if (out.length && out.length < full.videoAlpha.length) lite = out;
    } catch (e) {
      if (e instanceof NoEncoder) return { made, failed, noEncoder: true };
      console.error("[slab-lite]", r.id, (e as Error).message);
    }
    // only onto the render it was made from: a new render may have landed meanwhile
    const saved = await db.siteSlabRender.updateMany({
      where: { id: r.id, version: full.version, doneAt: full.doneAt },
      data: { videoLite: lite ? Buffer.from(lite) : null, liteSize: lite ? lite.length : LITE_NONE },
    });
    if (saved.count) { if (lite) made++; else failed++; }
  }
  return { made, failed, noEncoder: false };
}
