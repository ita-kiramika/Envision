"""Transparent cutouts of store product photos (for objects that stand on a surface)."""
from __future__ import annotations

import io
import threading
import urllib.parse
import urllib.request

import cv2
import numpy as np

_session = None
_lock = threading.Lock()
ALLOWED_HOSTS = {"static.wixstatic.com"}


def _rembg():
    global _session
    with _lock:
        if _session is None:
            from rembg import new_session

            _session = new_session("isnet-general-use")
    return _session


def fetch_store_image(url: str) -> bytes:
    host = urllib.parse.urlparse(url).hostname or ""
    if host not in ALLOWED_HOSTS:
        raise ValueError("Only store images are allowed.")
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.read(25 * 1024 * 1024)


def make_cutout(raw: bytes, height: int = 900) -> bytes:
    from PIL import Image
    from rembg import remove
    from scipy.ndimage import binary_fill_holes

    src = Image.open(io.BytesIO(raw)).convert("RGB")
    rgba = np.array(remove(src, session=_rembg()))
    a = rgba[..., 3]
    solid = binary_fill_holes(a > 128)
    a = np.where(solid & (a < 128), 255, a).astype(np.uint8)  # glaze highlights read as holes
    a = cv2.erode(a, np.ones((3, 3), np.uint8))  # trim the background fringe
    rgba[..., 3] = a
    ys, xs = np.where(a > 8)
    if not len(ys):
        raise ValueError("No piece found in the photo.")
    rgba = rgba[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
    k = height / rgba.shape[0]
    img = Image.fromarray(rgba).resize((max(1, round(rgba.shape[1] * k)), height), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=90, method=6)
    return buf.getvalue()
