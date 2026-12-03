"""
Kiramika Room Planner API.

POST /api/enhance        photo -> cleaned-up photo (JPEG)
POST /api/remove         photo + brushed mask -> photo with those things erased (JPEG)
POST /api/consult        live consult request (+ arranged photo) -> stored, emailed to Kiramika
GET  /api/products       catalog for the planner
GET  /api/consults       Kiramika-only list of requests (needs ADMIN_TOKEN)
GET  /api/health

Run: uvicorn app.main:app --reload --port 8000
"""
from __future__ import annotations

import io
import json
import os
import re
import time
from collections import defaultdict, deque
from pathlib import Path

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from fastapi.concurrency import run_in_threadpool

from . import consults, imaging

MAX_UPLOAD = 15 * 1024 * 1024
MAX_SIDE = 2400
PRODUCTS_FILE = Path(os.environ.get("PRODUCTS_FILE", Path(__file__).resolve().parents[2] / "public" / "products" / "products.json"))

app = FastAPI(title="Kiramika Room Planner API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:4173").split(",")],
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


@app.get("/api/products")
def products():
    # TODO(KIR-395): replace with Wix Stores catalog (same shape).
    return json.loads(PRODUCTS_FILE.read_text())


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


EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


@app.post("/api/consult")
async def consult(
    request: Request,
    name: str = Form(...),
    email: str = Form(...),
    phone: str = Form(""),
    preferred_times: str = Form(""),
    contact_method: str = Form("video"),
    message: str = Form(""),
    edit_requests: str = Form(""),
    pieces: str = Form("[]"),
    website: str = Form(""),  # honeypot: real people leave this empty
    image: UploadFile | None = File(None),
):
    _limit(request, per_minute=4)
    if website:
        return {"ok": True}
    name, email = name.strip()[:120], email.strip()[:200]
    if not name or not EMAIL_RE.match(email):
        raise HTTPException(400, "Please add your name and a valid email.")
    try:
        piece_list = json.loads(pieces)[:30]
    except json.JSONDecodeError:
        piece_list = []
    fields = dict(
        name=name,
        email=email,
        phone=phone.strip()[:40],
        preferred_times=preferred_times.strip()[:500],
        contact_method=contact_method if contact_method in {"video", "phone", "in-person"} else "video",
        message=message.strip()[:2000],
        edit_requests=edit_requests.strip()[:1000],
        pieces=piece_list,
    )
    img = None
    if image is not None:
        img = await image.read()
        if len(img) > MAX_UPLOAD:
            raise HTTPException(413, "That image is too large.")
    cid = consults.save_consult(fields, img)
    try:
        emailed = consults.notify_kiramika(cid, fields, img)
    except Exception:  # keep the request even if email fails
        emailed = False
    return {"ok": True, "id": cid, "emailed": emailed}


@app.get("/api/consults")
def list_requests(authorization: str = Header("")):
    token = os.environ.get("ADMIN_TOKEN")
    if not token or authorization != f"Bearer {token}":
        raise HTTPException(401, "Not authorized")
    return consults.list_consults()
