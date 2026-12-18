"""
Kiramika Envision photo tool (runs on a Hugging Face Space).

POST /api/edit           photo + one mask per circled area + a note for each -> edited photo (JPEG).
                         "Remove it" (or no note) erases with LaMa, free. Other notes use a
                         generative model (generative.py), which is off unless FAL_KEY is set.
POST /api/remove         photo + brushed mask -> photo with those things erased (JPEG)
POST /api/cutout         {"image_url": store photo} -> transparent WEBP cutout (used by the catalog sync)
POST /api/depth          photo -> small map of how far each part is from the camera (binary, see depth.pack)
POST /api/size           photo -> a guess at true size (pixels per inch) across the photo, with no measuring
POST /api/enhance        photo -> cleaned-up photo (JPEG). The web app brightens in the
                         browser; this server version is kept for future use.
GET  /api/health

Catalog and consult requests live in Supabase, not here. This server stores nothing.
Run: uvicorn app.main:app --reload --port 7860
"""
from __future__ import annotations

import json
import os
import time
from collections import defaultdict, deque

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from fastapi.concurrency import run_in_threadpool

from pydantic import BaseModel

from . import ar, cutout, depth, generative, imaging, scene, size

MAX_UPLOAD = 15 * 1024 * 1024
MAX_SIDE = 2400

app = FastAPI(title="Kiramika Room Planner API")
if os.environ.get("WARM_UP") == "1":  # set in the Space; tests skip it
    import threading

    threading.Thread(target=cutout.warm_up, daemon=True).start()
    threading.Thread(target=depth.warm_up, daemon=True).start()
    threading.Thread(target=scene.warm_up, daemon=True).start()
    threading.Thread(target=size.warm_up, daemon=True).start()
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "https://envision.kiramika.com,http://localhost:5173,http://localhost:4173").split(",")],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

# Simple per-IP rate limit for the heavy endpoints (in-memory; fine for one instance).
_hits: dict[str, deque] = defaultdict(deque)


def _limit(request: Request, per_minute: int = 12):
    ip = request.headers.get("x-forwarded-for", request.client.host if request.client else "?").split(",")[0].strip()
    q, now = _hits[ip], time.time()
    while q and now - q[0] > 60:
        q.popleft()
    if len(q) >= per_minute:
        raise HTTPException(429, "Too many requests. Please wait a minute and try again.")
    q.append(now)


async def _read_image(f: UploadFile, flag=cv2.IMREAD_COLOR) -> np.ndarray:
    data = await f.read()
    if len(data) > MAX_UPLOAD:
        raise HTTPException(413, "That photo is too large (15 MB max).")
    arr = cv2.imdecode(np.frombuffer(data, np.uint8), flag)
    if arr is None:
        raise HTTPException(400, "We couldn't read that image.")
    return arr


def _jpeg(rgb: np.ndarray) -> Response:
    ok, buf = cv2.imencode(".jpg", cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 92])
    return Response(buf.tobytes(), media_type="image/jpeg")


def _fit(rgb: np.ndarray) -> np.ndarray:
    h, w = rgb.shape[:2]
    k = min(1.0, MAX_SIDE / max(h, w))
    return rgb if k == 1 else cv2.resize(rgb, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA)


@app.get("/api/health")
def health():
    return {"ok": True, "writtenChanges": generative.available()}


@app.post("/api/enhance")
async def enhance(request: Request, photo: UploadFile = File(...)):
    _limit(request)
    rgb = _fit(cv2.cvtColor(await _read_image(photo), cv2.COLOR_BGR2RGB))
    return _jpeg(await run_in_threadpool(imaging.enhance, rgb))


@app.post("/api/depth")
async def depth_map(request: Request, photo: UploadFile = File(...)):
    _limit(request)
    rgb = _fit(cv2.cvtColor(await _read_image(photo), cv2.COLOR_BGR2RGB))
    try:
        d = await run_in_threadpool(depth.estimate, rgb)
    except Exception:  # noqa: BLE001 - model missing or download failed; the app keeps its usual sizing
        raise HTTPException(503, "Depth isn't available right now.")
    return Response(depth.pack(d), media_type="application/octet-stream", headers={"cache-control": "no-store"})


@app.post("/api/size")
async def size_guess(request: Request, photo: UploadFile = File(...)):
    """True size guessed from the photo alone (see size.py), so people can skip measuring."""
    _limit(request)
    rgb = _fit(cv2.cvtColor(await _read_image(photo), cv2.COLOR_BGR2RGB))
    try:
        return await run_in_threadpool(size.estimate, rgb)
    except Exception as e:  # noqa: BLE001 - model missing or download failed; the app asks for a measurement instead
        print("size guess failed:", repr(e), flush=True)
        raise HTTPException(503, f"We can't guess sizes right now. ({type(e).__name__}: {str(e)[:160]})")


@app.post("/api/scene")
async def room_scene(request: Request, photo: UploadFile = File(...)):
    """The room as a clean drawing: empty wall, floor and ceiling, plus each thing as its own shape."""
    _limit(request)
    rgb = _fit(cv2.cvtColor(await _read_image(photo), cv2.COLOR_BGR2RGB))
    try:
        return await run_in_threadpool(scene.analyse, rgb)
    except Exception:  # noqa: BLE001 - model missing or download failed; the app falls back to its own drawing
        raise HTTPException(503, "We couldn't pick out the things in your room right now.")


@app.post("/api/remove")
async def remove(request: Request, photo: UploadFile = File(...), mask: UploadFile = File(...)):
    _limit(request)
    rgb = _fit(cv2.cvtColor(await _read_image(photo), cv2.COLOR_BGR2RGB))
    m = await _read_image(mask, cv2.IMREAD_UNCHANGED)
    if m.ndim == 3:  # use alpha if present, else brightness
        m = m[..., 3] if m.shape[2] == 4 else cv2.cvtColor(m, cv2.COLOR_BGR2GRAY)
    if (m > 0).sum() == 0:
        raise HTTPException(400, "Brush over what you'd like removed first.")
    return _jpeg(await run_in_threadpool(imaging.remove_objects, rgb, m))


def _gray_mask(m: np.ndarray, shape) -> np.ndarray:
    if m.ndim == 3:
        m = m[..., 3] if m.shape[2] == 4 else cv2.cvtColor(m, cv2.COLOR_BGR2GRAY)
    m = ((m > 0) * 255).astype(np.uint8)
    if m.shape[:2] != shape[:2]:
        m = cv2.resize(m, (shape[1], shape[0]), interpolation=cv2.INTER_NEAREST)
    return m


@app.post("/api/edit")
async def edit(request: Request, photo: UploadFile = File(...), masks: list[UploadFile] = File(...), notes: str = Form("[]")):
    _limit(request, per_minute=6)
    try:
        note_list = [str(n)[:300] for n in json.loads(notes)]
    except (ValueError, TypeError):
        raise HTTPException(400, "Bad notes.")
    if not masks or len(masks) > 8:
        raise HTTPException(400, "Circle between 1 and 8 areas.")
    rgb = _fit(cv2.cvtColor(await _read_image(photo), cv2.COLOR_BGR2RGB))
    regions = []
    for i, f in enumerate(masks):
        m = _gray_mask(await _read_image(f, cv2.IMREAD_UNCHANGED), rgb.shape)
        if m.any():
            regions.append((m, note_list[i] if i < len(note_list) else ""))
    if not regions:
        raise HTTPException(400, "Circle what you'd like changed first.")
    if any(not generative.is_removal(n) for _, n in regions) and not generative.available():
        raise HTTPException(
            501, "We can remove things right now. Other changes are coming soon; add them to a consult request and we'll help."
        )

    def run():
        out = rgb
        removal = np.zeros(rgb.shape[:2], np.uint8)
        for m, n in regions:
            if generative.is_removal(n):
                removal |= m
        if removal.any():
            out = imaging.remove_objects(out, removal)
        for m, n in regions:
            if not generative.is_removal(n):
                out = generative.edit_region(out, m, n)
        return out

    try:
        return _jpeg(await run_in_threadpool(run))
    except generative.QuotaError:
        raise HTTPException(429, "We've hit today's limit for custom changes. Removing things still works.")
    except Exception:
        raise HTTPException(502, "That change didn't work. Try describing it differently, or try again.")


class CutoutIn(BaseModel):
    image_url: str
    kind: str = "object"  # "object" (stands on a surface) or "wall"
    aspect: float | None = None  # width / height from the listing, for wall art
    boxes: list[list[float]] | None = None  # boxes around the piece, as fractions of the photo
    set: bool | None = None  # False: one piece, keep only the main object; True: a set, keep every part
    flat: bool | None = None  # True: a print, painting or photograph, so a flat rectangle, never a cut-out shape


@app.post("/api/cutout")
async def make_cutout(request: Request, body: CutoutIn):
    _limit(request, per_minute=30)
    try:
        raw = await run_in_threadpool(cutout.fetch_store_image, body.image_url)
        if body.boxes and body.kind == "wall":
            webp, how = await run_in_threadpool(cutout.make_box_crop, raw, body.boxes[0]), "crop"
        elif body.boxes:
            webp, how = await run_in_threadpool(cutout.make_box_cutout, raw, body.boxes), "box"
        elif body.kind == "wall":
            webp, how = await run_in_threadpool(cutout.make_wall_cutout, raw, 1200, body.aspect, body.flat)
        else:
            webp, how = await run_in_threadpool(cutout.make_cutout, raw, 900, body.set), "shape"
    except ValueError as e:
        raise HTTPException(400, str(e))
    return Response(webp, media_type="image/webp", headers={"x-cutout": how})


AR_TYPES = {"glb": "model/gltf-binary", "usdz": "model/vnd.usdz+zip"}


@app.get("/api/ar/piece.{ext}")
async def ar_piece(request: Request, ext: str, img: str, w: float, h: float, wall: int = 0, flat: int = 0):
    """A piece as a true-size flat card for phone AR: .glb for Android, .usdz for iPhone."""
    if ext not in AR_TYPES:
        raise HTTPException(404, "Not found.")
    _limit(request, per_minute=30)
    try:
        png = await run_in_threadpool(lambda: ar.texture_png(ar.fetch_cutout(img)))
        build = ar.build_glb if ext == "glb" else ar.build_usdz
        data = build(png, w, h, bool(wall), bool(flat) and not wall)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception:
        raise HTTPException(502, "Couldn't load that piece.")
    return Response(data, media_type=AR_TYPES[ext], headers={"cache-control": "public, max-age=86400"})
