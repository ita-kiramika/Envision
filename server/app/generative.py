"""
Written changes inside a circled area ("make this wall white", "add a plant here").

Uses FLUX.1 Fill [pro] on fal.ai: we send a crop around the area, its mask and the
customer's words, then blend the result back into the full photo. Removal does not come
here; LaMa handles it for free.

Costs money (about $0.05 per edit at the time of writing), so it is OFF unless FAL_KEY is
set, and EDIT_DAILY_LIMIT caps how many paid edits run per day (default 40).
"""
from __future__ import annotations

import base64
import datetime as dt
import json
import os
import re
import threading
import urllib.request

import cv2
import numpy as np

FAL_URL = os.environ.get("FAL_FILL_URL", "https://fal.run/fal-ai/flux-pro/v1/fill")
DAILY_LIMIT = int(os.environ.get("EDIT_DAILY_LIMIT", "40"))

_REMOVE = re.compile(r"^\s*(remove|delete|erase|get rid of|take (it |this |that )?(out|away)|hide|clear|lose)\b", re.I)

_count_lock = threading.Lock()
_count = {"day": "", "n": 0}


def is_removal(note: str) -> bool:
    return not note.strip() or bool(_REMOVE.match(note))


def available() -> bool:
    return bool(os.environ.get("FAL_KEY"))


def _take_quota() -> bool:
    today = dt.date.today().isoformat()
    with _count_lock:
        if _count["day"] != today:
            _count.update(day=today, n=0)
        if _count["n"] >= DAILY_LIMIT:
            return False
        _count["n"] += 1
        return True


def _data_uri(rgb_or_gray: np.ndarray) -> str:
    img = rgb_or_gray if rgb_or_gray.ndim == 2 else cv2.cvtColor(rgb_or_gray, cv2.COLOR_RGB2BGR)
    ok, buf = cv2.imencode(".png", img)
    return "data:image/png;base64," + base64.b64encode(buf.tobytes()).decode()


def _call_fal(crop: np.ndarray, mask: np.ndarray, prompt: str) -> np.ndarray:
    body = json.dumps({
        "image_url": _data_uri(crop),
        "mask_url": _data_uri(mask),
        "prompt": f"{prompt}. Photorealistic interior photo, matching the room's existing lighting, perspective and colors.",
        "num_images": 1,
        "output_format": "png",
        "safety_tolerance": "2",
        "sync_mode": True,
    }).encode()
    req = urllib.request.Request(FAL_URL, data=body, method="POST", headers={
        "Authorization": f"Key {os.environ['FAL_KEY']}",
        "Content-Type": "application/json",
    })
    with urllib.request.urlopen(req, timeout=120) as r:
        out = json.loads(r.read())
    url = out["images"][0]["url"]
    if url.startswith("data:"):
        raw = base64.b64decode(url.split(",", 1)[1])
    else:
        with urllib.request.urlopen(url, timeout=60) as r:
            raw = r.read()
    bgr = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    return cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)


class QuotaError(Exception):
    pass


def edit_region(img: np.ndarray, mask: np.ndarray, prompt: str, pad_frac: float = 0.6, side: int = 1024) -> np.ndarray:
    """Apply a written change inside mask (uint8 >0). Returns a new full-size RGB image."""
    if not _take_quota():
        raise QuotaError()
    ys, xs = np.where(mask > 0)
    h0, w0 = ys.max() - ys.min() + 1, xs.max() - xs.min() + 1
    pad = int(max(h0, w0) * pad_frac) + 32
    y0, y1 = max(0, ys.min() - pad), min(img.shape[0], ys.max() + pad + 1)
    x0, x1 = max(0, xs.min() - pad), min(img.shape[1], xs.max() + pad + 1)
    crop, mc = img[y0:y1, x0:x1], mask[y0:y1, x0:x1]
    h, w = crop.shape[:2]
    k = side / max(h, w)
    nw, nh = max(64, round(w * k) // 16 * 16), max(64, round(h * k) // 16 * 16)
    ci = cv2.resize(crop, (nw, nh), interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC)
    mi = ((cv2.resize(mc, (nw, nh), interpolation=cv2.INTER_NEAREST) > 0) * 255).astype(np.uint8)
    r = _call_fal(ci, mi, prompt)
    r = cv2.resize(r, (w, h), interpolation=cv2.INTER_AREA)
    soft = np.clip(cv2.GaussianBlur((mc > 0).astype(np.float32), (0, 0), max(2, max(h, w) / 300))[..., None] * 1.5, 0, 1)
    out = img.copy()
    out[y0:y1, x0:x1] = (crop * (1 - soft) + r * soft).astype(np.uint8)
    return out
