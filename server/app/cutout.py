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


def _order(pts: np.ndarray) -> np.ndarray:
    """Corners as top-left, top-right, bottom-right, bottom-left."""
    s, d = pts.sum(1), np.diff(pts, axis=1).ravel()
    return np.array([pts[s.argmin()], pts[d.argmin()], pts[s.argmax()], pts[d.argmax()]], np.float32)


def make_wall_cutout(raw: bytes, height: int = 1200, aspect: float | None = None) -> tuple[bytes, str]:
    """Wall art from a store photo, which is often the piece hanging in a room.
    - Already transparent: crop to the piece.
    - Rectangular (framed print, canvas): find its four corners and straighten it, so a photo
      taken at an angle comes out square-on. `aspect` (width / height from the listing) fixes
      the shape when known.
    - Any other shape (plates, a fish): background removal, like tabletop pieces.
    Returns (webp bytes, how) where how is 'transparent', 'rectangle' or 'shape'."""
    from PIL import Image
    from rembg import remove

    src = Image.open(io.BytesIO(raw))
    if src.mode in ("RGBA", "LA", "P"):
        rgba = np.array(src.convert("RGBA"))
        a = rgba[..., 3]
        if (a < 250).mean() > 0.02:  # real transparency
            ys, xs = np.where(a > 8)
            return _webp(rgba[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1], height), "transparent"
    rgb = np.array(src.convert("RGB"))
    H, W = rgb.shape[:2]

    # Rectangular art: candidate four-sided shapes from edges, scored by how much detail is inside.
    best = _best_rectangle(rgb)
    if best is not None:
        q = best
        w = (np.linalg.norm(q[1] - q[0]) + np.linalg.norm(q[2] - q[3])) / 2
        h = (np.linalg.norm(q[3] - q[0]) + np.linalg.norm(q[2] - q[1])) / 2
        if aspect and 0.2 < aspect < 5 and abs(np.log((w / h) / aspect)) < 0.35:
            w = h * aspect  # trust the listing's shape over a slanted photo
        oh = height
        ow = max(1, round(oh * w / h))
        M = cv2.getPerspectiveTransform(q, np.float32([[0, 0], [ow, 0], [ow, oh], [0, oh]]))
        flat = cv2.warpPerspective(rgb, M, (ow, oh), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        t = max(1, round(0.006 * min(ow, oh)))  # trim so no sliver of wall shows at the edges
        flat = flat[t:-t, t:-t]
        oh, ow = flat.shape[:2]
        return _webp(np.dstack([flat, np.full((oh, ow), 255, np.uint8)]), height), "rectangle"

    mask = np.array(remove(Image.fromarray(rgb), session=_rembg(), only_mask=True))
    m = (mask > 128).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(m)
    if n > 1:
        big = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        m = (labels == big).astype(np.uint8)
    area = int(m.sum())
    if area < 0.02 * H * W:
        raise ValueError("No piece found in the photo.")
    if area > 0.95 * H * W:  # the piece fills the photo already
        return _webp(np.dstack([rgb, np.full((H, W), 255, np.uint8)]), height), "rectangle"

    rgba = np.array(remove(Image.fromarray(rgb), session=_rembg()))
    rgba[..., 3] = np.where(m > 0, rgba[..., 3], 0)
    ys, xs = np.where(rgba[..., 3] > 8)
    return _webp(rgba[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1], height), "shape"


def _best_rectangle(rgb: np.ndarray) -> np.ndarray | None:
    """The most art-like quadrilateral in the photo, or None.
    Candidates come from edges at a few thresholds; each must be convex, cover 3-92% of the
    photo, and the winner is the one with the most detail inside (art) relative to its
    surroundings (a plain wall), weighted a little by size."""
    H, W = rgb.shape[:2]
    k = 900 / max(H, W)
    small = cv2.resize(rgb, (round(W * k), round(H * k)), interpolation=cv2.INTER_AREA) if k < 1 else rgb
    k = min(k, 1.0)
    gray = cv2.cvtColor(small, cv2.COLOR_RGB2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    detail = np.abs(cv2.Laplacian(gray, cv2.CV_32F))
    h, w = gray.shape
    best, best_score = None, 0.0
    for lo, hi in ((30, 90), (50, 150), (80, 200)):
        edges = cv2.dilate(cv2.Canny(blur, lo, hi), np.ones((3, 3), np.uint8))
        cnts, _ = cv2.findContours(edges, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        for c in cnts:
            a = cv2.contourArea(c)
            if a < 0.03 * h * w or a > 0.92 * h * w:
                continue
            q = cv2.approxPolyDP(c, 0.03 * cv2.arcLength(c, True), True)
            if len(q) != 4 or not cv2.isContourConvex(q):
                continue
            inside = np.zeros_like(gray)
            cv2.fillConvexPoly(inside, q, 1)
            ring = cv2.dilate(inside, np.ones((25, 25), np.uint8)) - inside
            d_in = float(detail[inside > 0].mean())
            d_out = float(detail[ring > 0].mean()) + 1.0
            score = (d_in / d_out) * (a / (h * w)) ** 0.25
            if d_in > 4 and score > best_score:
                best, best_score = _order(q.reshape(4, 2).astype(np.float32)) / k, score
    return best


def _webp(rgba: np.ndarray, height: int) -> bytes:
    from PIL import Image

    k = height / rgba.shape[0]
    img = Image.fromarray(rgba).resize((max(1, round(rgba.shape[1] * k)), height), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=90, method=6)
    return buf.getvalue()
