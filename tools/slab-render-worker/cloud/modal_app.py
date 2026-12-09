"""Cardbit slab renders on rented cloud GPUs (Modal). Dec 9 2026.

Nothing runs (or bills) while the queue is empty. Every minute a tiny CPU function asks cardbit.com for the next
queued slab; when there is one it starts a GPU container with that job, and the container keeps claiming and
rendering until the queue is empty, then shuts down. Up to MAX_GPUS containers run at once, so a backlog of a few
hundred slabs clears in a few hours.

Deploy (from the machine that has the card backs, i.e. the render PC or a copy of its backs/ folder):
    pip install modal && modal setup                          # browser sign-in, once
    # Modal dashboard -> Secrets -> new "cardbit-slab-worker" with SLAB_RENDER_WORKER_TOKEN (same value as Railway app-site)
    modal deploy tools/slab-render-worker/cloud/modal_app.py   # (run from the repo root)
Test one slab without the schedule:  modal run tools/slab-render-worker/cloud/modal_app.py
Stop everything:                     modal app stop cardbit-slab-render
Knobs (environment at deploy time):  SLAB_GPU (default L40S), SLAB_MAX_GPUS (default 4), SLAB_BACKS_DIR.
"""

import os
from pathlib import Path

import modal

HERE = Path(__file__).resolve().parent
WORKER_DIR = HERE.parent  # worker.py, render_slab.py
GPU = os.environ.get("SLAB_GPU", "L40S")
MAX_GPUS = int(os.environ.get("SLAB_MAX_GPUS", "4"))
JOBS_PER_CONTAINER = 10  # a container hands back after ~30 min; the next tick starts a fresh one if work remains


def _backs_dir():
    """Standard card backs (en, ja-modern, ja-old) for slabs with no back photo. Kept out of the public repo."""
    for p in (os.environ.get("SLAB_BACKS_DIR", ""), WORKER_DIR / "backs", Path.home() / "CardbitSlabWorker" / "backs"):
        if p and Path(p).is_dir() and any(Path(p).iterdir()):
            return Path(p)
    raise SystemExit("Card backs not found: set SLAB_BACKS_DIR to the render PC's CardbitSlabWorker\\backs folder")


app = modal.App("cardbit-slab-render")
secret = modal.Secret.from_name("cardbit-slab-worker")  # SLAB_RENDER_WORKER_TOKEN
env = {"SITE_URL": "https://cardbit.com", "WORKER_NAME": "cloud-gpu", "RENDER_SAMPLES": "16", "RENDER_SECONDS": "6.6667",
       "RENDER_FPS": "30", "RENDER_DEVICE": "auto", "PYTHONUNBUFFERED": "1"}

# Dispatcher: stdlib only, starts in about a second.
light = (
    modal.Image.debian_slim(python_version="3.13")
    .env(env)
    .add_local_file(WORKER_DIR / "worker.py", "/worker/worker.py")
    .add_local_file(HERE / "cloud_worker.py", "/worker/cloud_worker.py")
)

# Renderer: same Blender (bpy 5.2.5 LTS) and ffmpeg pipeline as the PC. bpy needs a few X11/GL client libraries even
# headless. OptiX comes from the host NVIDIA driver; render_slab.py falls back to CUDA by itself if it's missing.
gpu_image = (
    modal.Image.debian_slim(python_version="3.13")
    .apt_install("ffmpeg", "libxkbcommon0", "libxrender1", "libxi6", "libxxf86vm1", "libxfixes3", "libxext6", "libx11-6",
                 "libsm6", "libgl1", "libegl1")
    .uv_pip_install("bpy==5.2.5", "numpy")
    .env({**env, "NVIDIA_DRIVER_CAPABILITIES": "all"})
    .add_local_file(WORKER_DIR / "render_slab.py", "/worker/render_slab.py")
    .add_local_file(WORKER_DIR / "worker.py", "/worker/worker.py")
    .add_local_file(HERE / "cloud_worker.py", "/worker/cloud_worker.py")
    .add_local_dir(_backs_dir() if modal.is_local() else "/worker/backs", "/worker/backs")
)


@app.function(image=gpu_image, gpu=GPU, cpu=4.0, memory=8192, secrets=[secret], max_containers=MAX_GPUS,
              timeout=2 * 60 * 60, retries=0)
def render_jobs(first_job: dict | None = None):
    import sys

    sys.path.insert(0, "/worker")
    import cloud_worker

    return cloud_worker.drain(first_job, max_jobs=JOBS_PER_CONTAINER)


@app.function(image=light, secrets=[secret], schedule=modal.Period(minutes=1), timeout=120, max_containers=1)
def dispatch():
    """Start one GPU container per queued slab, up to MAX_GPUS running at once. The claimed job is handed to the
    container, whose heartbeat starts within a couple of minutes (the site only takes a job back after 10)."""
    import sys

    sys.path.insert(0, "/worker")
    import cloud_worker

    stats = render_jobs.get_current_stats()
    free = MAX_GPUS - stats.num_total_runners - stats.backlog
    started = 0
    while started < free:
        job = cloud_worker.claim_one()
        if not job:
            break
        render_jobs.spawn(job)
        started += 1
    if started:
        print(f"started {started} GPU container(s); {stats.num_total_runners} already running")
    return started


@app.local_entrypoint()
def main():
    """modal run …/modal_app.py : render the next queued slab (if any) on one GPU and print the result."""
    print(render_jobs.remote())
