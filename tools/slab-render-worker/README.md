# Cardbit slab render worker

Renders Cardbit's own looping 360° turntable video for each graded slab queued in Card Broker (Cardbit workspace →
Slab Videos). Runs on the render PC (Windows, RTX 4080 Super) and talks only to cardbit.com:

1. Card Broker sends the slab's front/back photos (official grader scans or staff photos) to cardbit.com, which keeps the queue.
2. `worker.py` polls `POST /internal/slab-render-worker {op:"claim"}` every 20 s with its own token (`SLAB_RENDER_WORKER_TOKEN`).
3. It downloads the photos, runs `render_slab.py` (Blender 5.2 `bpy`, Cycles on the GPU with OptiX), moves the MP4 index to the front, and uploads `turntable.mp4` + `poster.jpg`.
4. cardbit.com serves them at `/media/slab/<id>/v<version>/…` with year-long caching and byte ranges. Until a video exists, pages show the front photo.

When the PC is off nothing breaks: slabs wait as "Waiting For Render PC". A job whose worker stops checking in for 10 minutes goes back to the queue; after 4 tries it shows as Failed in Card Broker.

The scene (slab model, acrylic, hover platform, digital floor, nebula wall, lights) is built in code in `render_slab.py`; no models or textures are imported besides the slab photos.

## Setup (once, on the render PC)

```powershell
winget install -e --id Python.Python.3.13      # if Python 3.13 isn't installed
powershell -ExecutionPolicy Bypass -File setup-windows.ps1
```

It installs to `%USERPROFILE%\CardbitSlabWorker`, makes a new worker token and copies it to the clipboard (paste it into Railway app-site as `SLAB_RENDER_WORKER_TOKEN`), test-renders a still on the GPU, and registers the "Cardbit Slab Worker" scheduled task (starts at logon, restarts if it stops). Log: `%USERPROFILE%\CardbitSlabWorker\worker.log`.

Quick checks: `venv\Scripts\python render_slab.py --front fixtures\front.jpg --back fixtures\back.jpg --out test --still-only` and `venv\Scripts\python worker.py --once`.

## Cloud GPUs (Dec 9 2026)

`cloud/` runs the same `worker.py` + `render_slab.py` on rented GPUs (Modal) so renders don't need the PC. A one-minute
schedule claims queued slabs and starts up to 4 GPU containers (L40S); each renders until the queue is empty and shuts
down, so nothing bills while the queue is empty. The PC worker and cloud GPUs can run side by side (claims use
SKIP LOCKED). Setup and knobs are at the top of `cloud/modal_app.py`. The token lives only in Modal's secret store
(`cardbit-slab-worker`). Card backs (`backs/`) stay out of this public repo: deploy from the render PC or set
`SLAB_BACKS_DIR`. `worker.py` and `render_slab.py` here match the PC's live 2026-12-09f copies (clear look).
