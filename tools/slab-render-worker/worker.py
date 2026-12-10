"""Cardbit slab render worker (runs on the render PC).

Polls cardbit.com for queued slabs, renders each with render_slab.py (Blender's Cycles on the GPU) and uploads the
turntable video and poster. Safe to stop at any time: a job whose worker goes quiet for 10 minutes goes back to the
queue on cardbit.com, and nothing is lost while the PC is off.

Config: worker.env next to this file (KEY=VALUE lines):
    SITE_URL=https://cardbit.com
    SLAB_RENDER_WORKER_TOKEN=...      (same value as the app-site Railway variable; never share it)
    WORKER_NAME=trevor-pc
    RENDER_SIZE=1080  RENDER_SAMPLES=128  RENDER_SECONDS=10  RENDER_FPS=30  RENDER_DEVICE=auto
Run: python worker.py            (or pythonw worker.py for no console window)
     python worker.py --once     (handle at most one job, then exit; for testing)
"""

import json
import logging
import logging.handlers
import os
import platform
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

HERE = os.path.dirname(os.path.abspath(__file__))
VERSION = "2026-12-09i"
# Look and size fixed in code (Trevor picked C Matte, then the "clear" depth fix, Dec 9): calm lighting, card reads inside the holder, camera closer, 720x720.
RENDER_LOOK = ["--light", "vivid", "--zoom", "1.18"]  # Trevor Dec 9: brighter slabs
RENDER_SIZE = "720"
CARD_BACKS = ("en", "ja-modern", "ja-old")


def load_env():
    cfg = {"SITE_URL": "https://cardbit.com", "WORKER_NAME": "render-pc", "RENDER_SIZE": "1080", "RENDER_SAMPLES": "128",
           "RENDER_SECONDS": "10", "RENDER_FPS": "30", "RENDER_DEVICE": "auto", "POLL_SECONDS": "20"}
    path = os.path.join(HERE, "worker.env")
    if os.path.exists(path):
        for line in open(path, encoding="utf-8"):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                cfg[k.strip()] = v.strip()
    cfg.update({k: v for k, v in os.environ.items() if k in cfg or k == "SLAB_RENDER_WORKER_TOKEN"})
    if len(cfg.get("SLAB_RENDER_WORKER_TOKEN", "")) < 32:
        sys.exit("SLAB_RENDER_WORKER_TOKEN is missing from worker.env")
    return cfg


CFG = load_env()
API = CFG["SITE_URL"].rstrip("/") + "/internal/slab-render-worker"
WORKER = CFG["WORKER_NAME"]

log = logging.getLogger("slab-worker")
log.setLevel(logging.INFO)
_h = logging.handlers.RotatingFileHandler(os.path.join(HERE, "worker.log"), maxBytes=2_000_000, backupCount=3, encoding="utf-8")
_h.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
log.addHandler(_h)
if sys.stdout and sys.stdout.isatty():
    log.addHandler(logging.StreamHandler(sys.stdout))


class Gone(Exception):
    """cardbit.com says the job isn't ours any more (re-queued or removed)."""


def request(method, url, data=None, headers=None, timeout=60):
    h = {"Authorization": "Bearer " + CFG["SLAB_RENDER_WORKER_TOKEN"], "User-Agent": "cardbit-slab-worker/" + VERSION}
    h.update(headers or {})
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read(), r.headers.get("Content-Type", "")
    except urllib.error.HTTPError as e:
        body = e.read()[:500].decode("utf-8", "replace")
        if e.code == 409:
            raise Gone(body)
        raise RuntimeError(f"HTTP {e.code}: {body}")


def post_json(payload, timeout=60):
    body, _ = request("POST", API, json.dumps(payload).encode(), {"Content-Type": "application/json"}, timeout)
    return json.loads(body)


def gpu_info():
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=name,driver_version", "--format=csv,noheader"], capture_output=True, text=True, timeout=10)
        return out.stdout.strip()[:200]
    except Exception:
        return ""


INFO = {"version": VERSION, "host": platform.node()[:60], "os": platform.platform()[:80], "gpu": gpu_info()}


def download_photo(job_id, side, folder):
    q = urllib.parse.urlencode({"op": "photo", "id": job_id, "side": side, "worker": WORKER})
    data, ctype = request("GET", f"{API}?{q}", timeout=120)
    ext = {"image/png": ".png", "image/webp": ".webp"}.get(ctype.split(";")[0], ".jpg")
    path = os.path.join(folder, side + ext)
    with open(path, "wb") as f:
        f.write(data)
    return path


def _pick(out, stem, jpeg_only=False):
    """(path, content type) for poster / poster_back: the transparent PNG, else the JPEG."""
    for ext, ctype in ((".jpg", "image/jpeg"),) if jpeg_only else ((".png", "image/png"), (".jpg", "image/jpeg")):
        p = os.path.join(out, stem + ext)
        if os.path.exists(p):
            return p, ctype
    return None, None


def upload_outputs(job_id, out, render_ms):
    """Send the free-floating renders: PNG posters + WebM (alpha) + MP4. A site that still only takes a JPEG poster
    refuses that (400/415/422): then send the JPEG posters (flattened on #050b0d) and the MP4 alone, once."""
    video = os.path.join(out, "turntable.mp4")
    webm = os.path.join(out, "turntable.webm")
    poster, pct = _pick(out, "poster")
    back, bct = _pick(out, "poster_back")
    files = [("video", video, "video/mp4"), ("poster", poster, pct)]
    if back:
        files.append(("back", back, bct))
    if os.path.exists(webm):
        files.append(("webm", webm, "video/webm"))
    alpha = os.path.join(out, "turntable-alpha.mp4")
    if os.path.exists(alpha):  # 720x1440 stacked alpha: colour on top, alpha below as grey
        files.append(("alpha", alpha, "video/mp4"))
    quality = os.path.join(out, "quality.json")
    if os.path.exists(quality):  # render check (2026-12-09g): flagged renders wait for staff on the site
        files.append(("quality", quality, "application/json"))
    try:
        upload(job_id, files, render_ms)
        return ("png+webm+alpha" if os.path.exists(alpha) else "png+webm") if pct == "image/png" else "jpeg"
    except RuntimeError as e:
        msg = str(e)
        # any validation refusal (the old site's wording may not name JPEG): retry once the old way
        if not msg.startswith(("HTTP 422", "HTTP 400", "HTTP 415")):
            raise
        jp, _ = _pick(out, "poster", jpeg_only=True)
        jb, _ = _pick(out, "poster_back", jpeg_only=True)
        if not jp:
            raise
        log.warning("site wants JPEG posters (%s); retrying with JPEG posters and MP4 only", msg[:160])
        files = [("video", video, "video/mp4"), ("poster", jp, "image/jpeg")]
        if jb:
            files.append(("back", jb, "image/jpeg"))
        if os.path.exists(quality):
            files.append(("quality", quality, "application/json"))
        upload(job_id, files, render_ms)
        return "jpeg-fallback"


def upload(job_id, files, render_ms):
    boundary = "----cardbit" + uuid.uuid4().hex
    parts = []
    for field, path, ctype in files:
        with open(path, "rb") as f:
            content = f.read()
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="{os.path.basename(path)}"\r\n'
            f"Content-Type: {ctype}\r\n\r\n".encode() + content + b"\r\n"
        )
    body = b"".join(parts) + f"--{boundary}--\r\n".encode()
    q = urllib.parse.urlencode({"op": "complete", "id": job_id, "worker": WORKER, "renderMs": int(render_ms)})
    request("POST", f"{API}?{q}", body, {"Content-Type": f"multipart/form-data; boundary={boundary}"}, timeout=300)


def faststart(path):
    """Move the MP4 index (moov) in front of the video data so browsers can start playing before the whole file
    arrives (Blender writes it at the end). Pure Python, same as ffmpeg's -movflags +faststart."""
    import struct
    data = open(path, "rb").read()
    atoms, i = [], 0
    while i + 8 <= len(data):
        size, kind = struct.unpack(">I4s", data[i:i + 8])
        if size == 1:
            size = struct.unpack(">Q", data[i + 8:i + 16])[0]
        elif size == 0:
            size = len(data) - i
        if size < 8:
            return False
        atoms.append((kind, i, size))
        i += size
    kinds = [a[0] for a in atoms]
    if b"moov" not in kinds or b"mdat" not in kinds or kinds.index(b"moov") < kinds.index(b"mdat"):
        return False
    moov_kind, moov_at, moov_size = atoms[kinds.index(b"moov")]
    moov = bytearray(data[moov_at:moov_at + moov_size])

    def patch(buf, start, end):
        j = start
        while j + 8 <= end:
            size, kind = struct.unpack(">I4s", buf[j:j + 8])
            if size < 8:
                return
            if kind in (b"trak", b"mdia", b"minf", b"stbl"):
                patch(buf, j + 8, j + size)
            elif kind == b"stco":
                n = struct.unpack(">I", buf[j + 12:j + 16])[0]
                for k in range(n):
                    o = j + 16 + 4 * k
                    struct.pack_into(">I", buf, o, struct.unpack(">I", buf[o:o + 4])[0] + moov_size)
            elif kind == b"co64":
                n = struct.unpack(">I", buf[j + 12:j + 16])[0]
                for k in range(n):
                    o = j + 16 + 8 * k
                    struct.pack_into(">Q", buf, o, struct.unpack(">Q", buf[o:o + 8])[0] + moov_size)
            j += size

    patch(moov, 8, len(moov))
    out = bytearray()
    for kind, at, size in atoms:
        if kind == b"moov":
            continue
        if kind == b"mdat" and not out.endswith(bytes(moov)):
            out += moov
        out += data[at:at + size]
    if len(out) != len(data):
        return False
    tmp = path + ".fs"
    open(tmp, "wb").write(out)
    os.replace(tmp, path)
    return True


def heartbeat_loop(job_id, stop, lost):
    while not stop.wait(60):
        try:
            if not post_json({"op": "heartbeat", "id": job_id, "worker": WORKER}, timeout=30).get("ok"):
                lost.set()
        except Exception as e:  # network blips are fine; the job is only taken back after 10 quiet minutes
            log.warning("heartbeat failed: %s", e)


def render(job):
    folder = tempfile.mkdtemp(prefix="cardbit-slab-")
    stop, lost = threading.Event(), threading.Event()
    hb = threading.Thread(target=heartbeat_loop, args=(job["id"], stop, lost), daemon=True)
    hb.start()
    started = time.time()
    try:
        front = download_photo(job["id"], "front", folder)
        back = download_photo(job["id"], "back", folder)
        out = os.path.join(folder, "out")
        cmd = [sys.executable.replace("pythonw.exe", "python.exe"), os.path.join(HERE, "render_slab.py"), "--front", front, "--back", back, "--out", out,
               "--size", RENDER_SIZE, "--samples", CFG["RENDER_SAMPLES"], "--seconds", CFG["RENDER_SECONDS"],
               "--fps", CFG["RENDER_FPS"], "--device", CFG["RENDER_DEVICE"], "--grader", job.get("grader") or "PSA"] + RENDER_LOOK
        kind = job.get("backKind")
        if kind in CARD_BACKS:  # no real back photo: build the back from a standard Pokemon card back
            cmd += ["--card-back", kind]
        log.info("rendering %s %s %s%s", job["grader"], job["cert"], job["id"], " card-back " + kind if kind in CARD_BACKS else "")
        flags = 0x08000000 if os.name == "nt" else 0  # CREATE_NO_WINDOW
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace", creationflags=flags)
        tail = []
        for line in p.stdout:
            if "[cardbit-slab]" in line or "Error" in line or "Traceback" in line:
                log.info(line.rstrip())
            tail = (tail + [line.rstrip()])[-25:]
            if lost.is_set():
                p.kill()
                raise Gone("job was taken back")
        if p.wait() != 0:
            raise RuntimeError("Blender exited with code %s: %s" % (p.returncode, " | ".join(tail[-6:])))
        video = os.path.join(out, "turntable.mp4")
        if not (os.path.exists(video) and _pick(out, "poster")[0]):
            raise RuntimeError("render finished without a video")
        try:
            faststart(video)  # no-op when ffmpeg already wrote it with +faststart
        except Exception as e:  # the video still plays without it, just starts a moment later
            log.warning("faststart skipped: %s", e)
        ms = (time.time() - started) * 1000
        how = upload_outputs(job["id"], out, ms)
        webm = os.path.join(out, "turntable.webm")
        log.info("done %s in %.0fs (mp4 %.1f MB, webm %s, sent %s)", job["id"], ms / 1000, os.path.getsize(video) / 1048576,
                 "%.1f MB" % (os.path.getsize(webm) / 1048576) if os.path.exists(webm) else "none", how)
    finally:
        stop.set()
        shutil.rmtree(folder, ignore_errors=True)


def main():
    once = "--once" in sys.argv
    poll = max(5, int(CFG["POLL_SECONDS"]))
    log.info("worker %s started (%s) â†’ %s", WORKER, INFO, CFG["SITE_URL"])
    delay = poll
    while True:
        try:
            job = post_json({"op": "claim", "worker": WORKER, "info": INFO}).get("job")
            delay = poll
        except Exception as e:
            log.warning("cardbit.com unreachable: %s", e)
            job, delay = None, min(delay * 2, 300)
        if job:
            try:
                render(job)
            except Gone as e:
                log.warning("job %s no longer ours: %s", job["id"], e)
            except Exception as e:
                log.exception("job %s failed", job["id"])
                try:
                    post_json({"op": "fail", "id": job["id"], "worker": WORKER, "error": str(e)[:900]})
                except Exception as e2:
                    log.warning("could not report failure: %s", e2)
            if once:
                return
            continue  # look for the next job right away
        if once:
            return
        time.sleep(delay)


if __name__ == "__main__":
    main()
