import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { PNG as PngFile } from "pngjs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  STALE_MS, claimJob, completeJob, failJob, heartbeat, isMp4, jobPhoto, listRenders, mediaFile, mediaUrls, parseRange,
  queueRender, readCheck, rejectedSlabs, renderStatuses, requeueRender, reviewRender, slabMedia, slabSpins, sniffImage, syncSlabRenders,
} from "./renders.server";
import { NoEncoder, makeLites } from "./lite.server";
import { ruleBreak, VIDEO_WAIT } from "../core/restock.server";

const url = process.env.TEST_DATABASE_URL;
const db = new PrismaClient({ datasources: { db: { url: url || "postgresql://localhost/unconfigured_test" } } });

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(40, 7)]);
const b64 = (b: Buffer) => b.toString("base64");

describe("file checks", () => {
  it("sniffs image and mp4 types from bytes", () => {
    expect(sniffImage(JPEG)).toBe("image/jpeg");
    expect(sniffImage(PNG)).toBe("image/png");
    expect(sniffImage(Buffer.from("RIFF0000WEBPVP8 "))).toBe("image/webp");
    expect(sniffImage(Buffer.from("<svg></svg>"))).toBeNull();
    expect(isMp4(MP4)).toBe(true);
    expect(isMp4(JPEG)).toBe(false);
  });
  it("parses single byte ranges", () => {
    expect(parseRange(null, 100)).toBeNull();
    expect(parseRange("bytes=0-", 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=10-19", 100)).toEqual({ start: 10, end: 19 });
    expect(parseRange("bytes=90-500", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=100-", 100)).toBe("invalid");
    expect(parseRange("bytes=5-1", 100)).toBe("invalid");
    expect(parseRange("bytes=0-1,5-6", 100)).toBeNull();
  });
  it("only exposes a video URL once a render exists", () => {
    expect(mediaUrls({ id: "abc", version: 2, videoSize: null })).toEqual({ photo: "/media/slab/abc/v2/front.jpg", back: "/media/slab/abc/v2/back.jpg", poster: null, posterBack: null, video: null, webm: null, alpha: null, lite: null, still: null, stillBack: null });
    expect(mediaUrls({ id: "abc", version: 3, videoSize: 10, posterBackSize: 5, alphaSize: 9 })).toMatchObject({ alpha: "/media/slab/abc/v3/turntable-alpha.mp4", still: "/media/slab/abc/v3/still.png", stillBack: "/media/slab/abc/v3/still-back.png" });
    expect(mediaUrls({ id: "abc", version: 3, videoSize: 10 }).video).toBe("/media/slab/abc/v3/turntable.mp4");
  });
});

describe("render check (Dec 9 2026)", () => {
  it("reads the worker's quality.json", () => {
    expect(readCheck(JSON.stringify({ ok: true, issues: [] }))).toEqual({ checkOk: true, checkIssues: [] });
    expect(readCheck({ issues: ["Card photo looks blurry", 5] })).toEqual({ checkOk: false, checkIssues: ["Card photo looks blurry"] });
    expect(readCheck(undefined)).toEqual({ checkOk: null, checkIssues: null }); // older workers send none
    expect(readCheck("not json")).toEqual({ checkOk: null, checkIssues: null });
  });
});

describe.skipIf(!url)("slab render queue", () => {
  beforeAll(() => {
    execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: "ignore" });
  });
  beforeEach(async () => {
    await db.siteSlabRender.deleteMany({});
    await db.siteRenderWorker.deleteMany({});
  });
  afterAll(async () => {
    await db.siteSlabRender.deleteMany({});
    await db.siteRenderWorker.deleteMany({});
    await db.$disconnect();
  });

  const queue = (cert = "12345678", extra: Record<string, unknown> = {}) =>
    queueRender(db, { grader: "psa", cert, title: "Test Slab", front: b64(JPEG), back: b64(PNG), ...extra }, "cardbroker:staff@example.com");

  it("reports render state per listed slab for Card Broker (Dec 9 2026)", async () => {
    const r = await queue("555");
    const before = await renderStatuses(db, [{ grader: "psa", cert: "555" }, { grader: "CGC", cert: "9 9" }, {}]);
    expect(before.statuses).toEqual([
      expect.objectContaining({ grader: "PSA", cert: "555", state: "queued", redo: false }),
      expect.objectContaining({ grader: "CGC", cert: "99", state: "none" }),
    ]);
    await db.siteSlabRender.update({ where: { id: r.id }, data: { status: "DONE", videoSize: 10, doneAt: new Date() } });
    expect((await renderStatuses(db, [{ grader: "PSA", cert: "555" }])).statuses[0]).toMatchObject({ state: "done" });
    await db.siteSlabRender.update({ where: { id: r.id }, data: { status: "QUEUED" } });
    expect((await renderStatuses(db, [{ grader: "PSA", cert: "555" }])).statuses[0]).toMatchObject({ state: "queued", redo: true });
  });

  it("holds a render its check flagged until staff Approve or Redo (Dec 9 2026)", async () => {
    const copy = await db.siteCopy.create({ data: {
      receiptKey: "check-render:" + Date.now(), printingKey: "pk", lookKey: "lk", faceKey: "fk", title: "Stufful TAG 9", game: "pokemon", setName: "Sun & Moon",
      number: "1", name: "Stufful", finish: "Holofoil", language: "English", condition: "TAG 9", kind: "slab", grader: "TAG",
      certNumber: "K4026625", photos: ["https://scans.example/front.jpg"], status: "DRAFT", slot: 200_003, pocket: 7,
    } });
    try {
      const r = await queueRender(db, { grader: "tag", cert: "K4026625", title: "Stufful", front: b64(JPEG), back: b64(PNG) }, null);
      await claimJob(db, "cloud-gpu");
      await completeJob(db, r.id, "cloud-gpu", { video: MP4, poster: JPEG, back: PNG, alpha: MP4, quality: JSON.stringify({ ok: false, issues: ["Card photo looks blurry"] }) });
      const fetcher = (async () => new Response(JPEG)) as unknown as typeof fetch;
      expect(await syncSlabRenders(db, { fetcher })).toMatchObject({ ready: 0 });
      let c = await db.siteCopy.findUniqueOrThrow({ where: { id: copy.id } });
      expect([c.videoReadyAt, c.renderVideo]).toEqual([null, null]);
      expect((await slabSpins(db, [{ grader: "TAG", certNumber: "K4026625" }])).size).toBe(0);
      expect((await renderStatuses(db, [{ grader: "TAG", cert: "K4026625" }])).statuses[0]).toMatchObject({ state: "check", issues: ["Card photo looks blurry"] });
      const rej = await rejectedSlabs(db);
      expect(rej.slabs).toEqual([expect.objectContaining({ grader: "TAG", cert: "K4026625", issues: ["Card photo looks blurry"], copies: [expect.objectContaining({ id: copy.id, status: "DRAFT", location: "Slab Shelf 1 · Box 2 · Row 1 · Slab 7" })] })]);

      // Redo sends it round again; a clean render goes straight in
      await reviewRender(db, { grader: "TAG", cert: "K4026625", action: "redo" }, "staff");
      expect((await renderStatuses(db, [{ grader: "TAG", cert: "K4026625" }])).statuses[0]).toMatchObject({ state: "queued" });
      await claimJob(db, "cloud-gpu");
      await completeJob(db, r.id, "cloud-gpu", { video: MP4, poster: JPEG, back: PNG, alpha: MP4, quality: JSON.stringify({ ok: true, issues: [] }) });
      expect(await syncSlabRenders(db, { fetcher })).toMatchObject({ ready: 1 });
      c = await db.siteCopy.findUniqueOrThrow({ where: { id: copy.id } });
      expect(c.renderVideo).toBe(`/media/slab/${r.id}/v2/turntable.mp4`);

      // a flagged re-render of a live slab hides the render; Approve brings it back
      await requeueRender(db, r.id, null);
      await claimJob(db, "cloud-gpu");
      await completeJob(db, r.id, "cloud-gpu", { video: MP4, poster: JPEG, back: PNG, alpha: MP4, quality: { ok: false, issues: ["TAG label looks blank"] } });
      await syncSlabRenders(db, { fetcher });
      expect((await db.siteCopy.findUniqueOrThrow({ where: { id: copy.id } })).renderVideo).toBeNull();
      await expect(reviewRender(db, { grader: "TAG", cert: "K4026625", action: "nope" }, "staff")).rejects.toThrow(/Approve or Redo/);
      await reviewRender(db, { grader: "TAG", cert: "K4026625", action: "approve" }, "staff@example.com");
      await syncSlabRenders(db, { fetcher });
      expect((await db.siteCopy.findUniqueOrThrow({ where: { id: copy.id } })).renderVideo).toBe(`/media/slab/${r.id}/v3/turntable.mp4`);
      expect((await slabSpins(db, [{ grader: "TAG", certNumber: "K4026625" }])).size).toBe(1);
      expect((await renderStatuses(db, [{ grader: "TAG", cert: "K4026625" }])).statuses[0]).toMatchObject({ state: "done", issues: null });
    } finally {
      await db.siteCopy.delete({ where: { id: copy.id } });
    }
  });

  it("sends renders the old check rejected round once more after the check fix (Dec 9 2026)", async () => {
    const copy = await db.siteCopy.create({ data: {
      receiptKey: "recheck-render:" + Date.now(), printingKey: "pk", lookKey: "lk", faceKey: "fk", title: "Cleffa CGC 9.5", game: "pokemon", setName: "SV3",
      number: "113", name: "Cleffa", finish: "Holofoil", language: "Japanese", condition: "CGC 9.5", kind: "slab", grader: "CGC",
      certNumber: "1401018327005", photos: ["https://scans.example/front.jpg"], status: "DRAFT",
    } });
    try {
      const r = await queueRender(db, { grader: "cgc", cert: "1401018327005", title: "Cleffa", front: b64(JPEG), back: b64(PNG) }, null);
      await claimJob(db, "cloud-gpu");
      await completeJob(db, r.id, "cloud-gpu", { video: MP4, poster: JPEG, back: PNG, alpha: MP4, quality: { ok: false, issues: ["Couldn't find the card and label in the front photo"] } });
      await db.siteSlabRender.update({ where: { id: r.id }, data: { doneAt: new Date("2026-12-10T02:00:00Z"), requestedBy: "auto:vivid" } });
      const fetcher = (async () => new Response(JPEG)) as unknown as typeof fetch;
      await syncSlabRenders(db, { fetcher });
      expect(await db.siteSlabRender.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: "QUEUED", requestedBy: "auto:recheck" });
      // still held out of packs while it re-renders
      expect((await db.siteCopy.findUniqueOrThrow({ where: { id: copy.id } })).videoReadyAt).toBeNull();
      await claimJob(db, "cloud-gpu");
      await completeJob(db, r.id, "cloud-gpu", { video: MP4, poster: JPEG, back: PNG, alpha: MP4, quality: { ok: true, issues: [] } });
      expect(await syncSlabRenders(db, { fetcher })).toMatchObject({ ready: 1 });
      // only once: a render rejected again after the fix stays rejected
      await db.siteSlabRender.update({ where: { id: r.id }, data: { checkOk: false, doneAt: new Date("2026-12-10T02:00:00Z") } });
      await syncSlabRenders(db, { fetcher });
      expect((await db.siteSlabRender.findUniqueOrThrow({ where: { id: r.id } })).status).toBe("DONE");
    } finally {
      await db.siteCopy.delete({ where: { id: copy.id } });
    }
  });

  it("rejects bad input", async () => {
    await expect(queueRender(db, { grader: "XYZ", cert: "1", front: b64(JPEG), back: b64(JPEG) }, null)).rejects.toThrow(/grader/);
    await expect(queue("12345678", { front: Buffer.from("<svg/>").toString("base64") })).rejects.toThrow(/JPEG, PNG or WebP/);
  });

  it("queues, claims once, serves photos to the owner, completes, and shows the video", async () => {
    const r = await queue();
    expect(r.status).toBe("QUEUED");
    expect(r.video).toBeNull();
    expect((await slabMedia(db, "PSA", "12345678"))?.photo).toBe(`/media/slab/${r.id}/v1/front.jpg`);

    const [a, b] = await Promise.all([claimJob(db, "pc-a"), claimJob(db, "pc-b")]);
    const winners = [a.job, b.job].filter(Boolean);
    expect(winners).toHaveLength(1);
    const worker = a.job ? "pc-a" : "pc-b";
    const other = a.job ? "pc-b" : "pc-a";

    expect((await jobPhoto(db, r.id, "back", worker)).type).toBe("image/png");
    await expect(jobPhoto(db, r.id, "front", other)).rejects.toThrow(/no longer yours/);
    expect((await heartbeat(db, r.id, worker)).ok).toBe(true);

    await expect(completeJob(db, r.id, worker, { video: JPEG, poster: JPEG })).rejects.toThrow(/MP4/);
    await completeJob(db, r.id, worker, { video: MP4, poster: JPEG, renderMs: 1234 });
    const m = await slabMedia(db, "PSA", "12345678");
    expect(m?.video).toBe(`/media/slab/${r.id}/v1/turntable.mp4`);
    const f = await mediaFile(db, r.id, "turntable.mp4");
    expect(Buffer.from(f!.data!).equals(MP4)).toBe(true);

    const list = await listRenders(db);
    expect(list.counts.DONE).toBe(1);
    expect(list.workers.map((w) => w.id).sort()).toEqual(["pc-a", "pc-b"]);
    expect(list.workers.every((w) => w.online)).toBe(true);

    // re-render: old video stays until the new one lands, then the version (and URL) changes
    await requeueRender(db, r.id, null);
    expect((await slabMedia(db, "PSA", "12345678"))?.video).toBe(`/media/slab/${r.id}/v1/turntable.mp4`);
    await claimJob(db, worker);
    await completeJob(db, r.id, worker, { video: MP4, poster: JPEG });
    expect((await slabMedia(db, "PSA", "12345678"))?.video).toBe(`/media/slab/${r.id}/v2/turntable.mp4`);
  });

  it("takes back a job whose PC went quiet, and gives up after repeated failures", async () => {
    const r = await queue();
    await claimJob(db, "pc-a");
    expect((await claimJob(db, "pc-b")).job).toBeNull();
    const later = new Date(Date.now() + STALE_MS + 1000);
    expect((await claimJob(db, "pc-b", undefined, later)).job?.id).toBe(r.id);
    // the first PC wakes up: its upload is refused
    await expect(completeJob(db, r.id, "pc-a", { video: MP4, poster: JPEG })).rejects.toThrow(/no longer yours/);

    await failJob(db, r.id, "pc-b", "boom 1");
    expect((await db.siteSlabRender.findUnique({ where: { id: r.id } }))?.status).toBe("QUEUED");
    // attempts so far: 2 (first PC + takeover); MAX_ATTEMPTS = 4
    for (let i = 0; i < 2; i++) {
      await claimJob(db, "pc-b");
      await failJob(db, r.id, "pc-b", `boom ${i + 2}`);
    }
    const row = await db.siteSlabRender.findUnique({ where: { id: r.id } });
    expect(row?.status).toBe("FAILED");
    expect(row?.error).toBe("boom 3");
    expect((await claimJob(db, "pc-b")).job).toBeNull();
  });

  it("serves the front still full size and 220 px wide for small tiles (Dec 24 2026)", async () => {
    const r = await queue();
    const { job } = await claimJob(db, "pc-a");
    const slab = new PngFile({ width: 600, height: 600 });
    for (let y = 20; y < 580; y++) for (let x = 120; x < 480; x++) slab.data.set([x % 256, y % 256, 90, 255], (y * 600 + x) * 4);
    await completeJob(db, job!.id, "pc-a", { video: MP4, poster: PngFile.sync.write(slab) });
    const [full, small] = [await mediaFile(db, r.id, "still.webp"), await mediaFile(db, r.id, "still-220.webp")];
    expect([full!.type, small!.type]).toEqual(["image/webp", "image/webp"]);
    const width = (b: Uint8Array) => (b[12] === 0x56 && b[15] === 0x58 ? 1 + (b[24] | (b[25] << 8) | (b[26] << 16)) : (b[26] | (b[27] << 8)) & 0x3fff);
    expect(width(full!.data!)).toBe(394); // the slab is 360 px wide, plus 3% of its height each side
    expect(width(small!.data!)).toBe(220);
    expect(small!.data!.length).toBeLessThan(full!.data!.length);
  });

  it("queues listed slabs automatically and holds them out of packs until the video is done (Dec 8 2026)", async () => {
    const copy = await db.siteCopy.create({ data: {
      receiptKey: "auto-render:" + Date.now(), printingKey: "pk", lookKey: "lk", faceKey: "fk", title: "Erika's Tangela TAG 10", game: "pokemon", setName: "ME: Ascended Heroes",
      number: "218/217", name: "Erika's Tangela", finish: "Holofoil", language: "English", condition: "TAG 10", kind: "slab", grader: "TAG",
      certNumber: "N8883080", photos: ["https://scans.example/front.jpg", "https://scans.example/back.jpg"], status: "DRAFT",
    } });
    try {
      const fetcher = (async (u: string) => new Response(u.endsWith("front.jpg") ? JPEG : PNG)) as unknown as typeof fetch;
      const pack = { languages: null, eras: null, itemKinds: ["slab"], minValueBits: null, maxValueBits: null, typeCaps: null, style: "pack" };
      expect(ruleBreak(pack, copy, 5000)).toBe(VIDEO_WAIT);
      expect(ruleBreak({ ...pack, style: "box" }, copy, 5000)).toBeNull(); // Mystery Boxes don't wait
      expect(await syncSlabRenders(db, { fetcher })).toEqual({ queued: 1, ready: 0, skipped: 0 });
      const job = await db.siteSlabRender.findUniqueOrThrow({ where: { grader_cert: { grader: "TAG", cert: "N8883080" } } });
      expect([job.status, job.frontType, job.backType, job.requestedBy]).toEqual(["QUEUED", "image/jpeg", "image/png", "auto:listed"]);
      expect(await syncSlabRenders(db, { fetcher })).toEqual({ queued: 0, ready: 0, skipped: 0 }); // queued once
      await db.siteSlabRender.update({ where: { id: job.id }, data: { status: "DONE", videoSize: 100 } });
      expect(await syncSlabRenders(db, { fetcher })).toMatchObject({ ready: 1 });
      const ready = await db.siteCopy.findUniqueOrThrow({ where: { id: copy.id } });
      expect(ready.videoReadyAt).not.toBeNull();
      expect(ruleBreak(pack, ready, 5000)).toBeNull();
      // Render stills everywhere (Dec 8 2026): the copy carries the render URLs; a render without a back still goes
      // round once more for it, and the copy picks up the new version's front, back and video.
      const base = `/media/slab/${job.id}/v1`;
      expect([ready.renderFront, ready.renderBack, ready.renderVideo]).toEqual([`${base}/still.png`, null, `${base}/turntable.mp4`]);
      expect((await db.siteSlabRender.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("QUEUED");
      await db.siteSlabRender.update({ where: { id: job.id }, data: { status: "DONE", version: 2, posterBack: Buffer.from(JPEG), posterBackSize: JPEG.length } });
      await syncSlabRenders(db, { fetcher });
      const again = await db.siteCopy.findUniqueOrThrow({ where: { id: copy.id } });
      const b2 = `/media/slab/${job.id}/v2`;
      expect([again.renderFront, again.renderBack, again.renderVideo]).toEqual([`${b2}/still.png`, `${b2}/still-back.png`, `${b2}/turntable.mp4`]);
      await db.siteSlabRender.update({ where: { id: job.id }, data: { posterBack: null, posterBackSize: null } });
      await syncSlabRenders(db, { fetcher });
      expect((await db.siteSlabRender.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("DONE"); // only once
      expect(job.backKind).toBeNull(); // it had a back photo
      // No back photo: the standard card back for the language and era.
      const jp = await db.siteCopy.create({ data: {
        receiptKey: "auto-render-jp:" + Date.now(), printingKey: "pk2", lookKey: "lk", faceKey: "fk", title: "Charizard PSA 9", game: "pokemon", setName: "Base Set",
        number: "6", name: "Charizard", finish: "Holofoil", language: "Japanese", condition: "PSA 9", kind: "slab", grader: "PSA",
        certNumber: "11112222", photos: ["https://scans.example/front.jpg"], status: "DRAFT",
      } });
      try {
        await syncSlabRenders(db, { fetcher });
        const j2 = await db.siteSlabRender.findUniqueOrThrow({ where: { grader_cert: { grader: "PSA", cert: "11112222" } } });
        expect([j2.backKind, j2.backType]).toEqual(["ja-old", "image/jpeg"]);
      } finally {
        await db.siteCopy.delete({ where: { id: jp.id } });
      }
    } finally {
      await db.siteCopy.delete({ where: { id: copy.id } });
    }
  });

  it("makes one light phone copy per render and drops it when a new video lands (Dec 21 2026)", async () => {
    const r = await queue("777");
    const alpha = Buffer.concat([MP4, Buffer.alloc(200, 1)]);
    const full = { status: "DONE", video: MP4, videoSize: MP4.length, videoAlpha: alpha, alphaSize: alpha.length, doneAt: new Date() } as const;
    await db.siteSlabRender.update({ where: { id: r.id }, data: full });
    const spin = async () => (await slabSpins(db, [{ grader: "PSA", certNumber: "777" }])).get("PSA|777");
    expect(await spin()).toMatchObject({ lite: null, alpha: expect.stringContaining("turntable-alpha.mp4"), poster: expect.stringContaining("poster.webp") });
    // no ffmpeg: nothing is marked, so it's made once ffmpeg is there
    expect(await makeLites(db, { encode: async () => { throw new NoEncoder("none"); } })).toMatchObject({ made: 0, noEncoder: true });
    expect(await makeLites(db, { encode: async () => new Uint8Array(MP4) })).toMatchObject({ made: 1, failed: 0 });
    expect((await spin())?.lite).toMatch(/turntable-lite\.mp4$/);
    expect((await mediaFile(db, r.id, "turntable-lite.mp4"))?.data?.length).toBe(MP4.length);
    expect(await makeLites(db, { encode: async () => { throw new Error("not called"); } })).toMatchObject({ made: 0, failed: 0 });
    // re-render: the old light copy goes with the old video
    await db.siteSlabRender.update({ where: { id: r.id }, data: { status: "QUEUED", attempts: 0 } });
    const job = (await claimJob(db, "pc-1")).job!;
    await completeJob(db, job.id, "pc-1", { video: MP4, poster: JPEG, alpha });
    expect((await spin())?.lite).toBeNull();
    // a copy that can't be made is tried once, and the full video stays
    expect(await makeLites(db, { encode: async () => { throw new Error("bad file"); } })).toMatchObject({ made: 0, failed: 1 });
    expect(await makeLites(db, { encode: async () => new Uint8Array(MP4) })).toMatchObject({ made: 0 });
    expect(await spin()).toMatchObject({ lite: null, alpha: expect.stringContaining("turntable-alpha.mp4") });
  });
});
