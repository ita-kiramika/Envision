"""
Kiramika Envision photo tool (runs on a Hugging Face Space).

POST /api/remove         photo + brushed mask -> photo with those things erased (JPEG)
POST /api/enhance        photo -> cleaned-up photo (JPEG). The web app brightens in the
                         browser; this server version is kept for future use.
GET  /api/health

Catalog and consult requests live in Supabase, not here. This server stores nothing.
Run: uvicorn app.main:app --reload --port 7860
"""
from __future__ import annotations

import os
import time
from collections import defaultdict, deque

import cv2
import numpy as np
from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from fastapi.concurrency import run_in_threadpool

from . import imaging

MAX_UPLOAD = 15 * 1024 * 1024
MAX_SIDE = 2400

app = FastAPI(title="Kiramika Room Planner API")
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
    return {"ok": True}


@app.post("/api/enhance")
async def enhance(request: Request, photo: UploadFile = File(...)):
    _limit(request)
    rgb = _fit(cv2.cvtColor(await _read_image(photo), cv2.COLOR_BGR2RGB))
    return _jpeg(await run_in_threadpool(imaging.enhance, rgb))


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
