"""Transparent cutouts of store product photos (for objects that stand on a surface)."""
from __future__ import annotations

import io
import os
import threading
import urllib.parse
import urllib.request

import cv2
import numpy as np

_session = None
_strong = None
_sam = None
_lock = threading.Lock()
_sam_lock = threading.Lock()
# One SAM run at a time: several at once run the small server out of memory.
_sam_run = threading.Lock()
ALLOWED_HOSTS = {"static.wixstatic.com"}


# BiRefNet (MIT licence) finds edges and dark pieces better than the older ISNet model.
# The lite version runs on the free CPU server. It downloads on first use; if that fails, ISNet is used.
MODEL = os.environ.get("CUTOUT_MODEL", "birefnet-general-lite")


def _rembg():
    global _session
    with _lock:
        if _session is None:
            from rembg import new_session

            try:
                _session = new_session(MODEL)
            except Exception:  # noqa: BLE001 - fall back to the model shipped in the image
                _session = new_session("isnet-general-use")
    return _session


# The full BiRefNet (MIT licence too): slower and needs more memory, but cleaner edges on glaze,
# handles and thin parts. Used when Kiramika asks for a cutout again from admin.
STRONG_MODEL = os.environ.get("CUTOUT_STRONG_MODEL", "birefnet-general")
_strong_lock = threading.Lock()
# One strong run at a time: the full model is big for the small server.
_strong_run = threading.Lock()
_use_strong = threading.local()


def _strong_session():
    global _strong
    with _strong_lock:
        if _strong is None:
            from rembg import new_session

            try:
                _strong = new_session(STRONG_MODEL)
            except Exception:  # noqa: BLE001 - no download: fall back to the lite model
                _strong = _rembg()
    return _strong


class strong:
    """with strong(True): cutouts in this thread use the full model."""

    def __init__(self, on: bool):
        self.on = bool(on)

    def __enter__(self):
        self.prev = getattr(_use_strong, "on", False)
        _use_strong.on = self.on
        if self.on:
            _strong_run.acquire()
        return self

    def __exit__(self, *exc):
        if self.on:
            _strong_run.release()
        _use_strong.on = self.prev
        return False


def _session_now():
    return _strong_session() if getattr(_use_strong, "on", False) else _rembg()


def _mask(rgb: np.ndarray) -> np.ndarray:
    """0-255 mask of the main subject, from the background remover."""
    from PIL import Image
    from rembg import remove

    return np.array(remove(Image.fromarray(rgb), session=_session_now(), only_mask=True))


def _cut(rgb: np.ndarray) -> np.ndarray:
    """RGBA with the background removed (soft edges kept)."""
    from PIL import Image
    from rembg import remove

    return np.array(remove(Image.fromarray(rgb), session=_session_now()))


def _sam_session():
    """SAM cuts out the one object inside a box, so props, flowers and branches around it stay out."""
    global _sam
    with _sam_lock:
        if _sam is None:
            from rembg import new_session

            _sam = new_session("sam", sam_model="sam_vit_b_01ec64")
    return _sam


def warm_up() -> None:
    """Load the models in the background at startup so the first cutout isn't slow."""
    try:
        _rembg()
        _sam_session()
    except Exception:  # noqa: BLE001 - a failed warm-up just means the first request loads them
        pass


def fetch_store_image(url: str) -> bytes:
    host = urllib.parse.urlparse(url).hostname or ""
    if host not in ALLOWED_HOSTS:
        raise ValueError("Only store images are allowed.")
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.read(25 * 1024 * 1024)


def make_cutout(raw: bytes, height: int = 900, is_set: bool | None = None) -> bytes:
    """is_set False: one piece, so only the main object is kept (props beside it are dropped).
    True or unknown: separate parts of similar size are kept, so a set of cups stays a set."""
    from PIL import Image
    from scipy.ndimage import binary_fill_holes

    src = Image.open(io.BytesIO(raw)).convert("RGB")
    rgba = _cut(np.array(src))
    a = rgba[..., 3]
    solid = binary_fill_holes(a > 128)
    a = np.where(solid & (a < 128), 255, a).astype(np.uint8)  # glaze highlights read as holes
    a = cv2.erode(a, np.ones((3, 3), np.uint8))  # trim the background fringe
    a = _main_only(a) if is_set is False else _drop_specks(a)
    rgba[..., 3] = a
    # Crop where the piece is solid, so a faint shadow under it doesn't add to its height.
    ys, xs = np.where(a > 128)
    if not len(ys):
        raise ValueError("No piece found in the photo.")
    rgba = rgba[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
    k = height / rgba.shape[0]
    img = Image.fromarray(rgba).resize((max(1, round(rgba.shape[1] * k)), height), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=90, method=6)
    return buf.getvalue()


def _drop_specks(a: np.ndarray) -> np.ndarray:
    """Removes separate bits much smaller than the piece (a leaf, a crumb, part of a prop at the edge).
    Bits at least a fifth the size of the largest are kept, so a set of cups stays a set."""
    n, labels, stats, _ = cv2.connectedComponentsWithStats((a > 128).astype(np.uint8))
    if n <= 2:
        return a
    areas = stats[1:, cv2.CC_STAT_AREA]
    keep = np.zeros(n, bool)
    keep[1:] = areas >= 0.2 * areas.max()
    solid = keep[labels]
    near = cv2.dilate(solid.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0  # keep soft edges of kept bits
    return np.where(near, a, 0).astype(np.uint8)


def _main_only(a: np.ndarray) -> np.ndarray:
    """Keeps the largest object and anything touching it (a branch in a vase), and drops
    separate objects beside it (a wine bottle next to a vase)."""
    solid = (a > 128).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(solid)
    if n <= 2:
        return a
    big = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    gap = max(3, round(0.01 * float(np.hypot(*a.shape))))
    reach = cv2.dilate((labels == big).astype(np.uint8), np.ones((2 * gap + 1, 2 * gap + 1), np.uint8)) > 0
    keep = np.zeros(n, bool)
    keep[np.unique(labels[reach & (solid > 0)])] = True
    keep[0] = False
    near = cv2.dilate(keep[labels].astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    return np.where(near, a, 0).astype(np.uint8)


def make_box_cutout(raw: bytes, boxes: list[list[float]], height: int = 900) -> bytes:
    """Cuts out only what's inside each box, drawn by Kiramika around the piece in a store photo.
    Boxes are [left, top, right, bottom] as fractions of the photo's width and height. Several
    boxes (a set of cups) are joined into one picture."""
    from PIL import Image
    from rembg import remove
    from scipy.ndimage import binary_fill_holes

    src = Image.open(io.BytesIO(raw)).convert("RGB")
    k = min(1.0, 1600 / max(src.size))
    if k < 1:
        src = src.resize((round(src.width * k), round(src.height * k)), Image.LANCZOS)
    W, H = src.size
    rgb = np.array(src)
    union = np.zeros((H, W), bool)
    rects = []
    for b in boxes[:12]:
        if len(b) != 4:
            raise ValueError("Each box needs four numbers.")
        l, t, r, btm = (min(1.0, max(0.0, float(v))) for v in b)
        if r - l < 0.02 or btm - t < 0.02:
            raise ValueError("A box is too small.")
        rects.append((round(l * W), round(t * H), round(r * W), round(btm * H)))
    sam = _sam_session()
    with _sam_run:
        # Read the photo once, then find the piece in each box (much faster for sets).
        prepared = sam.prepare_image(src) if hasattr(sam, "prepare_image") else None
        for x1, y1, x2, y2 in rects:
            prompt = [{"type": "rectangle", "label": 1, "data": [x1, y1, x2, y2]}]
            if prepared is not None:
                m = np.array(prepared.predict(sam_prompt=prompt)[0]) > 128
            else:
                m = np.array(remove(src, session=sam, only_mask=True, sam_prompt=prompt)) > 128
            pad_x, pad_y = round(0.03 * W), round(0.03 * H)
            clip = np.zeros_like(m)
            clip[max(0, y1 - pad_y) : y2 + pad_y, max(0, x1 - pad_x) : x2 + pad_x] = True
            # Clean each box on its own: a small piece in its own box (a menorah's cup) is wanted.
            one = (binary_fill_holes(m & clip) * 255).astype(np.uint8)
            union |= _drop_specks(one) > 128
    if union.sum() < 0.002 * H * W:
        raise ValueError("No piece found inside the box.")
    a = (union * 255).astype(np.uint8)
    a = cv2.erode(a, np.ones((3, 3), np.uint8))
    a = cv2.GaussianBlur(a, (3, 3), 0)
    ys, xs = np.where(a > 128)
    rgba = np.dstack([rgb, a])[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
    return _webp(rgba, height)


def make_box_crop(raw: bytes, box: list[float], height: int = 1200, aspect: float | None = None) -> bytes:
    """Wall art: the box Kiramika drew is the piece's edge, so crop to it exactly.
    Works where finding the edge fails, like a white panel on a white wall.
    Eight numbers instead of four are the piece's corners (top-left, top-right, bottom-right,
    bottom-left, each x then y as fractions of the photo): a piece photographed at an angle
    is straightened to face front."""
    from PIL import Image

    if len(box) == 8:
        src = Image.open(io.BytesIO(raw)).convert("RGB")
        W, H = src.size
        pts = np.float32([[min(1.0, max(0.0, float(box[i]))) * W, min(1.0, max(0.0, float(box[i + 1]))) * H] for i in (0, 2, 4, 6)])
        q = _order(pts)
        if cv2.contourArea(q) < 0.0004 * W * H:
            raise ValueError("The corners are too close together.")
        return _webp(_straighten(np.array(src), q, height, aspect), height)
    if len(box) != 4:
        raise ValueError("Each box needs four numbers.")
    src = Image.open(io.BytesIO(raw)).convert("RGB")
    W, H = src.size
    l, t, r, btm = (min(1.0, max(0.0, float(v))) for v in box)
    if r - l < 0.02 or btm - t < 0.02:
        raise ValueError("A box is too small.")
    rgb = np.array(src.crop((round(l * W), round(t * H), round(r * W), round(btm * H))))
    alpha = np.full(rgb.shape[:2], 255, np.uint8)
    return _webp(np.dstack([rgb, alpha]), height)


def _order(pts: np.ndarray) -> np.ndarray:
    """Corners as top-left, top-right, bottom-right, bottom-left."""
    s, d = pts.sum(1), np.diff(pts, axis=1).ravel()
    return np.array([pts[s.argmin()], pts[d.argmin()], pts[s.argmax()], pts[d.argmax()]], np.float32)


def make_wall_cutout(raw: bytes, height: int = 1200, aspect: float | None = None, flat: bool | None = None) -> tuple[bytes, str]:
    """Wall art from a store photo, which is often the piece hanging in a room.
    - Already transparent: crop to the piece.
    - On a plain backdrop (even a dark print on a dark backdrop): found by its colour
      difference from the backdrop, then straightened if it's rectangular.
    - Rectangular (framed print, canvas): find its four corners and straighten it, so a photo
      taken at an angle comes out square-on. `aspect` (width / height from the listing) fixes
      the shape when known.
    - Any other shape (plates, a fish): background removal, like tabletop pieces.
    - The art fills the whole photo (a painting shot edge to edge): the photo is the piece.
      `flat` (the listing says print, painting or photograph) means it is a rectangle, so a shape
      that background removal finds is something painted in it, not the piece.
    Returns (webp bytes, how) where how is 'transparent', 'rectangle', 'shape' or 'full'."""
    from PIL import Image

    src = Image.open(io.BytesIO(raw))
    if src.mode in ("RGBA", "LA", "P"):
        rgba = np.array(src.convert("RGBA"))
        a = rgba[..., 3]
        if (a < 250).mean() > 0.02:  # real transparency
            ys, xs = np.where(a > 8)
            return _webp(rgba[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1], height), "transparent"
    rgb = np.array(src.convert("RGB"))
    H, W = rgb.shape[:2]
    full = np.dstack([rgb, np.full((H, W), 255, np.uint8)])

    found = _on_backdrop(rgb)
    if found is not None:
        kind, data = found
        if kind == "rectangle":
            if _fits_listing(data, aspect):
                return _webp(_straighten(rgb, data, height, aspect), height), "rectangle"
        else:
            rgba = np.dstack([rgb, data])
            ys, xs = np.where(data > 8)
            return _webp(rgba[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1], height), "shape"

    # Rectangular art: candidate four-sided shapes from edges, scored by how much detail is inside.
    best = _best_rectangle(rgb)
    if best is not None and _fits_listing(best, aspect):
        return _webp(_straighten(rgb, best, height, aspect), height), "rectangle"

    shape_ok = aspect is None or not (0.2 < aspect < 5) or abs(np.log((W / H) / aspect)) < 0.25
    m = (_mask(rgb) > 128).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(m)
    if n > 1:
        big = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        m = (labels == big).astype(np.uint8)
    area = int(m.sum())
    if area < 0.02 * H * W:
        # Nothing stands out from a background: a painting photographed edge to edge.
        if shape_ok:
            return _webp(full, height), "full"
        raise ValueError("No piece found in the photo.")
    if area > 0.95 * H * W or (shape_ok and _touches_edges(m) >= 3):
        return _webp(full, height), "full"  # the piece fills the photo already
    if _echoed_outside(rgb, m) or (flat and area < 0.15 * H * W):
        # The "object" is one bright patch of a painting: its colours turn up all over the rest of
        # the photo, which a wall or a room around a shaped piece doesn't do. (A print with a small
        # thing found in it is the same: a print hanging in a room fills more of the photo.)
        if shape_ok:
            return _webp(full, height), "full"
        raise ValueError("No piece found in the photo.")
    if flat:
        # A print, painting or photograph is a rectangle: take the rectangle around what was found.
        c = max(cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0], key=cv2.contourArea)
        q = _order(cv2.boxPoints(cv2.minAreaRect(c)).astype(np.float32))
        return _webp(_straighten(rgb, q, height, aspect), height), "rectangle"

    ys, xs = np.where(m > 0)
    box = np.float32([[xs.min(), ys.min()], [xs.max() + 1, ys.min()], [xs.max() + 1, ys.max() + 1], [xs.min(), ys.max() + 1]])
    if not _fits_listing(box, aspect):
        # A shape far from the listing's proportions is one part of the piece (one shape painted on a
        # white panel hanging on a white wall, say), not the piece.
        if shape_ok:
            return _webp(full, height), "full"
        raise ValueError("No piece found in the photo.")

    rgba = _cut(rgb)
    rgba[..., 3] = np.where(m > 0, rgba[..., 3], 0)
    ys, xs = np.where(rgba[..., 3] > 8)
    return _webp(rgba[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1], height), "shape"


def _straighten(rgb: np.ndarray, q: np.ndarray, height: int, aspect: float | None) -> np.ndarray:
    """Warps the four corners q (tl, tr, br, bl) to a flat, square-on RGBA picture."""
    w = (np.linalg.norm(q[1] - q[0]) + np.linalg.norm(q[2] - q[3])) / 2
    h = (np.linalg.norm(q[3] - q[0]) + np.linalg.norm(q[2] - q[1])) / 2
    if aspect and 0.2 < aspect < 5 and abs(np.log((w / h) / aspect)) < 0.35:
        w = h * aspect  # trust the listing's shape over a slanted photo
    oh = height
    ow = max(1, round(oh * w / h))
    M = cv2.getPerspectiveTransform(q.astype(np.float32), np.float32([[0, 0], [ow, 0], [ow, oh], [0, oh]]))
    flat = cv2.warpPerspective(rgb, M, (ow, oh), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    t = max(1, round(0.006 * min(ow, oh)))  # trim so no sliver of wall shows at the edges
    flat = flat[t:-t, t:-t]
    oh, ow = flat.shape[:2]
    return np.dstack([flat, np.full((oh, ow), 255, np.uint8)])


def _fits_listing(q: np.ndarray, aspect: float | None) -> bool:
    """False when a found rectangle is far from the listing's shape (a shadow strip beside a white
    panel, say). Either way round counts, since listings don't always say which number is the height."""
    if not aspect or not (0.2 < aspect < 5):
        return True
    w = (np.linalg.norm(q[1] - q[0]) + np.linalg.norm(q[2] - q[3])) / 2
    h = (np.linalg.norm(q[3] - q[0]) + np.linalg.norm(q[2] - q[1])) / 2
    if h <= 0 or w <= 0:
        return False
    r = abs(np.log((w / h) / aspect))
    return min(r, abs(np.log((h / w) / aspect))) < 0.5


def _echoed_outside(rgb: np.ndarray, m: np.ndarray) -> bool:
    """True when the found object's strong colours also cover more than 5% of the photo around
    it, which means it is a part of a painting rather than a piece on a wall."""
    H, W = m.shape
    k = min(1.0, 400 / max(H, W))
    size = (max(1, round(W * k)), max(1, round(H * k)))
    lab = cv2.cvtColor(cv2.resize(rgb, size, interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2LAB).astype(np.float32)
    inside = cv2.resize(m, size, interpolation=cv2.INTER_NEAREST) > 0
    near = cv2.dilate(inside.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    ab = lab[..., 1:] - 128
    colourful = np.linalg.norm(ab, axis=2) > 18
    obj = ab[inside & colourful]
    if len(obj) < 0.2 * max(1, inside.sum()):
        return False  # a mostly plain piece: colour says nothing
    hues = np.arctan2(obj[:, 1], obj[:, 0])
    hist, edges = np.histogram(hues, bins=24, range=(-np.pi, np.pi))
    main = hist >= 0.15 * len(obj)  # the piece's main hues, and the hues either side of them
    main = main | np.roll(main, 1) | np.roll(main, -1)
    out = ~near
    if out.sum() < 0.1 * out.size:
        return False
    oh = np.arctan2(ab[..., 1], ab[..., 0])
    idx = np.clip(np.digitize(oh, edges) - 1, 0, 23)
    echo = out & colourful & main[idx]
    return echo.sum() > 0.05 * out.sum()


def _touches_edges(m: np.ndarray) -> int:
    """How many of the photo's four edges the mask reaches (within 1.5%)."""
    H, W = m.shape
    ys, xs = np.where(m > 0)
    if not len(ys):
        return 0
    py, px = max(1, round(0.015 * H)), max(1, round(0.015 * W))
    return int(ys.min() <= py) + int(xs.min() <= px) + int(ys.max() >= H - 1 - py) + int(xs.max() >= W - 1 - px)


def _on_backdrop(rgb: np.ndarray):
    """A piece on a plain, even backdrop (a studio sheet or a bare wall), found by how far each
    pixel's colour is from the backdrop's. Works when edges are faint, like a dark print on a
    dark backdrop. Returns ("rectangle", corners), ("shape", alpha) or None."""
    from scipy.ndimage import binary_fill_holes

    H, W = rgb.shape[:2]
    k = min(1.0, 900 / max(H, W))
    small = cv2.resize(rgb, (round(W * k), round(H * k)), interpolation=cv2.INTER_AREA) if k < 1 else rgb
    lab = cv2.cvtColor(small, cv2.COLOR_RGB2LAB).astype(np.float32)
    h, w = lab.shape[:2]
    b = max(2, round(0.02 * min(h, w)))
    sides = [lab[:b].reshape(-1, 3), lab[-b:].reshape(-1, 3), lab[:, :b].reshape(-1, 3), lab[:, -b:].reshape(-1, 3)]
    meds = np.array([np.median(s, 0) for s in sides])
    spreads = [float(np.percentile(np.linalg.norm(s - m, axis=1), 90)) for s, m in zip(sides, meds)]
    # Plain: every side even, and all sides the same colour.
    if max(spreads) > 14 or np.linalg.norm(meds - meds.mean(0), axis=1).max() > 10:
        return None
    back = np.median(np.concatenate(sides), 0)
    dist = np.linalg.norm(lab - back, axis=2)
    m = (dist > max(8.0, 1.5 * max(spreads))).astype(np.uint8)
    r = max(3, round(0.01 * min(h, w)))
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((2 * r + 1, 2 * r + 1), np.uint8))
    n, labels, stats, _ = cv2.connectedComponentsWithStats(m)
    # Of the separate things on the backdrop (art, a sofa below it), take the one with the
    # most detail inside, weighted a little by size: art has detail, furniture is mostly plain.
    gray = cv2.cvtColor(small, cv2.COLOR_RGB2GRAY)
    detail = np.abs(cv2.Laplacian(gray, cv2.CV_32F))
    best, best_score = None, 0.0
    for i in range(1, n):
        frac = stats[i, cv2.CC_STAT_AREA] / (h * w)
        if frac < 0.03 or frac > 0.95:
            continue
        one = binary_fill_holes(labels == i).astype(np.uint8)
        if _touches_edges(one) >= 2:
            continue
        inner = cv2.erode(one, np.ones((7, 7), np.uint8)) > 0
        d = float(detail[inner].mean()) if inner.any() else 0.0
        score = (d + 1.0) * frac**0.25
        if score > best_score:
            best, best_score = one, score
    if best is None:
        return None
    # A real backdrop is empty apart from the piece. When much else stands out from it outside
    # the piece (more blocks of the same painting), the "backdrop" is part of the art: let the
    # other checks decide.
    near = cv2.dilate(best, np.ones((2 * r + 1, 2 * r + 1), np.uint8)) > 0
    outside = (labels > 0) & ~near
    if outside.sum() > 0.02 * max(1, (~near).sum()):
        return None
    m = best
    area = int(m.sum())
    cnts, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    c = max(cnts, key=cv2.contourArea)
    # Four-sided (a print or canvas, maybe photographed at an angle): straighten it.
    q = cv2.approxPolyDP(c, 0.02 * cv2.arcLength(c, True), True)
    if len(q) == 4 and cv2.isContourConvex(q) and area / max(1.0, cv2.contourArea(q)) >= 0.95:
        return "rectangle", _order(q.reshape(4, 2).astype(np.float32)) / k
    rect = cv2.minAreaRect(c)
    if area / max(1.0, rect[1][0] * rect[1][1]) >= 0.93:
        return "rectangle", _order(cv2.boxPoints(rect).astype(np.float32)) / k
    alpha = cv2.resize((m * 255).astype(np.uint8), (W, H), interpolation=cv2.INTER_LINEAR)
    alpha = cv2.erode(alpha, np.ones((3, 3), np.uint8))
    return "shape", cv2.GaussianBlur(alpha, (3, 3), 0)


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
