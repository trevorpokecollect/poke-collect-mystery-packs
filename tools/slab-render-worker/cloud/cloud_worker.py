"""Cloud side of the Cardbit slab render worker (Dec 9 2026: renders move off Trevor's PC onto rented GPUs).

Plain Python on top of ../worker.py, so the cloud renders with exactly the same renderer, look and upload code as
the PC. The cloud host (modal_app.py) only decides WHEN to run it and on WHICH GPU:

    claim_one()            claim the oldest queued slab from cardbit.com (None when the queue is empty)
    drain(job, max_jobs)   render that job, then keep claiming and rendering until the queue is empty or max_jobs

Every job goes through the same /internal/slab-render-worker API as the PC (claim, photo, heartbeat, complete,
fail), so the PC worker and any number of cloud GPUs can run side by side: claims use FOR UPDATE SKIP LOCKED and a
job whose worker goes quiet for 10 minutes goes back to the queue.

Config comes from the environment (no worker.env in the cloud):
    SLAB_RENDER_WORKER_TOKEN   from the cloud provider's secret store (never in code, logs or the repo)
    SITE_URL                   default https://cardbit.com
    WORKER_NAME                default cloud-gpu (shows in the site's worker list)
    RENDER_SAMPLES / RENDER_SECONDS / RENDER_FPS / RENDER_DEVICE   same meaning as on the PC
"""

import logging
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
# worker.py + render_slab.py + backs/ sit next to this file in the container, one folder up in the repo
for _p in (HERE, os.path.dirname(HERE)):
    if os.path.exists(os.path.join(_p, "worker.py")):
        sys.path.insert(0, _p)
        break

# Trevor's Modal secret names the key SLAB_RENDER_TOKEN; accept either name (value never logged)
if not os.environ.get("SLAB_RENDER_WORKER_TOKEN") and os.environ.get("SLAB_RENDER_TOKEN"):
    os.environ["SLAB_RENDER_WORKER_TOKEN"] = os.environ["SLAB_RENDER_TOKEN"]
os.environ.setdefault("WORKER_NAME", "cloud-gpu")
# The PC look as of Dec 8 2026 8:34 PM CT (Trevor picked setting C): 16 samples, 200 frames at 30 fps.
os.environ.setdefault("RENDER_SAMPLES", "16")
os.environ.setdefault("RENDER_SECONDS", "6.6667")
os.environ.setdefault("RENDER_FPS", "30")

import worker as w  # noqa: E402  (reads the token from the environment; exits if it is missing)

if not any(isinstance(h, logging.StreamHandler) and getattr(h, "stream", None) is sys.stdout for h in w.log.handlers):
    _h = logging.StreamHandler(sys.stdout)  # the cloud keeps stdout as the log
    _h.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    w.log.addHandler(_h)
log = w.log


def claim_one():
    return w.post_json({"op": "claim", "worker": w.WORKER, "info": w.INFO}).get("job")


def handle(job):
    """Render one claimed job. Returns True when the video landed. Failures are reported to the site (which retries
    the job up to 4 times) and never raised, so one bad slab can't stop the rest of a batch."""
    try:
        w.render(job)
        return True
    except w.Gone as e:
        log.warning("job %s no longer ours: %s", job["id"], e)
    except Exception as e:
        log.exception("job %s failed", job["id"])
        try:
            w.post_json({"op": "fail", "id": job["id"], "worker": w.WORKER, "error": ("[cloud] " + str(e))[:900]})
        except Exception as e2:
            log.warning("could not report failure: %s", e2)
    return False


def drain(first_job=None, max_jobs=10):
    """Render first_job (if any), then keep claiming until the queue is empty or max_jobs is reached."""
    done = tried = 0
    started = time.time()
    job = first_job or claim_one()
    while job:
        tried += 1
        done += handle(job)
        if tried >= max_jobs:
            break
        job = claim_one()
    log.info("batch finished: %d of %d rendered in %.0fs on %s", done, tried, time.time() - started, w.INFO.get("gpu") or "no GPU")
    return {"rendered": done, "tried": tried}


if __name__ == "__main__":  # local test: python cloud_worker.py [max_jobs]
    print(drain(max_jobs=int(sys.argv[1]) if len(sys.argv) > 1 else 1))
