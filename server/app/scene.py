"""Turns a room photo into a simple drawn scene: a clean wall, floor and ceiling, plus each thing
in the room as its own shape, so the web app can draw the room and let people take things out.

The model is UperNet with a ConvNeXt-Tiny backbone trained on ADE20K (openmmlab/upernet-convnext-tiny,
MIT licence). It labels every pixel with one of 150 kinds of thing (wall, floor, sofa, lamp...).
It downloads on first use (about 240 MB) and runs in a few seconds on the free CPU server.

What the browser gets back:
- shell: the empty room (wall, floor, ceiling) as one smooth picture, with everything else taken out
- floor / ceiling: where the wall meets them, as points across the width (to draw clean lines)
- objects: one entry per thing, with its outline, name and colour, in drawing order
All coordinates are fractions of the photo's width and height, so they fit the photo at any size.
"""
from __future__ import annotations

import base64
import os
import threading

import cv2
import numpy as np

MODEL_ID = os.environ.get("SCENE_MODEL", "openmmlab/upernet-convnext-tiny")
SIDE = 640  # analysis size (long side)
MODEL_SIDE = 512  # what the model sees (long side, multiples of 32)
MEAN = np.array([123.675, 116.28, 103.53], np.float32)
STD = np.array([58.395, 57.12, 57.375], np.float32)

WALL, FLOOR, CEILING = 1, 2, 3

WALL_NAMES = {"wall", "building", "house", "column"}
FLOOR_NAMES = {"floor", "road", "sidewalk", "path", "earth", "dirt track", "land"}
CEILING_NAMES = {"ceiling"}
# Seen through a window. Joined to the window they show through.
VIEW_NAMES = {
    "sky", "tree", "grass", "mountain", "skyscraper", "sea", "water", "river", "lake", "hill", "palm",
    "field", "sand", "rock", "car", "bus", "truck", "van", "tower", "bridge", "streetlight", "boat",
    "airplane", "ship", "pier", "traffic light", "awning", "fence",
}
RUG_NAMES = {"rug"}
# Part of the room itself. Still removable, but listed after the furniture and kept by default.
FIXTURE_NAMES = {
    "windowpane", "door", "screen door", "curtain", "blind", "fireplace", "radiator", "stairs",
    "stairway", "step", "bannister", "railing", "sconce", "light", "chandelier", "hood", "sink",
    "countertop", "counter", "kitchen island", "stove", "oven", "dishwasher", "refrigerator", "washer",
    "toilet", "bathtub", "shower", "escalator",
}
PRETTY = {
    "windowpane": "Window", "chest of drawers": "Dresser", "television receiver": "TV", "crt screen": "Screen",
    "ashcan": "Trash can", "plaything": "Toy", "base": "Stand", "case": "Display case", "apparel": "Clothes",
    "bannister": "Banister", "buffet": "Sideboard", "swivel chair": "Desk chair", "bulletin board": "Pinboard",
    "sconce": "Wall light", "flower": "Flowers", "painting": "Picture", "signboard": "Sign", "trade name": "Sign",
    "screen door": "Screen door", "stairway": "Stairs", "step": "Step", "countertop": "Countertop",
    "pool table": "Pool table", "coffee table": "Coffee table", "kitchen island": "Kitchen island",
}

_model = None
_lock = threading.Lock()
_run = threading.Lock()


def pretty(name: str) -> str:
    n = name.strip().lower()
    return PRETTY.get(n, n[:1].upper() + n[1:])


def _load():
    global _model
    with _lock:
        if _model is None:
            import torch
            from transformers import UperNetForSemanticSegmentation

            torch.set_num_threads(max(1, (os.cpu_count() or 2)))
            m = UperNetForSemanticSegmentation.from_pretrained(MODEL_ID)
            m.eval()
            names = [m.config.id2label[i] for i in range(len(m.config.id2label))]
            _model = (m, names)
    return _model


def warm_up() -> None:
    try:
        _load()
    except Exception:  # noqa: BLE001 - the first request will try again
        pass


def _fit(rgb: np.ndarray, side: int) -> np.ndarray:
    h, w = rgb.shape[:2]
    k = side / max(h, w)
    return cv2.resize(rgb, (max(1, round(w * k)), max(1, round(h * k))), interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_LINEAR)


def segment(rgb: np.ndarray) -> tuple[np.ndarray, list[str]]:
    """Label map at the analysis size (long side SIDE) and the model's class names."""
    import torch

    m, names = _load()
    small = _fit(rgb, SIDE)
    h, w = small.shape[:2]
    k = MODEL_SIDE / max(h, w)
    iw, ih = max(32, round(w * k / 32) * 32), max(32, round(h * k / 32) * 32)
    x = cv2.resize(small, (iw, ih), interpolation=cv2.INTER_AREA).astype(np.float32)
    x = ((x - MEAN) / STD).transpose(2, 0, 1)[None]
    with _run, torch.inference_mode():
        logits = m(pixel_values=torch.from_numpy(np.ascontiguousarray(x))).logits
        logits = torch.nn.functional.interpolate(logits, size=(h, w), mode="bilinear", align_corners=False)
        labels = logits.argmax(1)[0].numpy().astype(np.int32)
    return labels, names


# ---------------------------------------------------------------- turning labels into a scene


def _roles(labels: np.ndarray, names: list[str]) -> tuple[np.ndarray, dict[int, str]]:
    """Role per pixel: WALL, FLOOR, CEILING, or 0 for a thing. Also the kind of each class."""
    lut = np.zeros(len(names), np.uint8)
    kind: dict[int, str] = {}
    for i, n in enumerate(names):
        n = n.strip().lower()
        if n in WALL_NAMES:
            lut[i] = WALL
        elif n in FLOOR_NAMES:
            lut[i] = FLOOR
        elif n in CEILING_NAMES:
            lut[i] = CEILING
        elif n in VIEW_NAMES:
            kind[i] = "view"
        elif n in RUG_NAMES:
            kind[i] = "rug"
        elif n in FIXTURE_NAMES:
            kind[i] = "fixture"
        else:
            kind[i] = "thing"
    return lut[labels], kind


def _ransac(pts: np.ndarray, tol: float, rng: np.random.Generator, tries: int = 200):
    """Best line y = a x + b through most points. Returns (a, b, inlier mask) or None."""
    if len(pts) < 2:
        return None
    best = None
    for _ in range(tries):
        i, j = rng.choice(len(pts), 2, replace=False)
        (x1, y1), (x2, y2) = pts[i], pts[j]
        if abs(x2 - x1) < 1e-6:
            continue
        a = (y2 - y1) / (x2 - x1)
        if abs(a) > 3:  # steeper than a floor line ever is
            continue
        inl = np.abs(pts[:, 1] - (a * pts[:, 0] + y1 - a * x1)) < tol
        if best is None or inl.sum() > best.sum():
            best = inl
    if best is None or best.sum() < 2:
        return None
    a, b = np.polyfit(pts[best, 0], pts[best, 1], 1)
    inl = np.abs(pts[:, 1] - (a * pts[:, 0] + b)) < tol
    return float(a), float(b), inl


def _edge_line(pts: np.ndarray, w: int, h: int, floor: bool) -> np.ndarray | None:
    """Where the wall meets the floor (or ceiling) at every column, from contact points.
    One straight line, or two meeting in a corner of the room."""
    if len(pts) < max(6, w * 0.03):
        return None
    rng = np.random.default_rng(7)
    tol = max(2.0, h * 0.012)
    first = _ransac(pts, tol, rng)
    if first is None:
        return None
    a1, b1, in1 = first
    xs = np.arange(w, dtype=np.float32)
    y = a1 * xs + b1
    rest = pts[~in1]
    if len(rest) >= max(8, 0.2 * len(pts)):
        second = _ransac(rest, tol, rng)
        if second is not None:
            a2, b2, in2 = second
            if in2.sum() >= 0.6 * len(rest) and a1 * a2 < 0 and abs(a1 - a2) > 0.05:
                xc = (b2 - b1) / (a1 - a2)
                if 0 < xc < w:
                    y2 = a2 * xs + b2
                    y = np.maximum(y, y2) if floor else np.minimum(y, y2)
    return np.clip(y, 0, h)


def _contacts(role: np.ndarray, upper: int, lower: int, bottom_most: bool) -> np.ndarray:
    """(x, y) where a run of `upper` sits right on a run of `lower` in a column."""
    h, w = role.shape
    run = max(2, h // 60)
    pts = []
    for x in range(w):
        col = role[:, x]
        hits = np.nonzero((col[:-1] == upper) & (col[1:] == lower))[0]
        good = [y for y in hits if (col[max(0, y - run + 1) : y + 1] == upper).all() and (col[y + 1 : y + 1 + run] == lower).all()]
        if good:
            pts.append((x, (good[-1] if bottom_most else good[0]) + 1))
    return np.array(pts, np.float32).reshape(-1, 2)


def _field(img: np.ndarray, mask: np.ndarray, low: int = 96) -> np.ndarray | None:
    """A smooth colour field from the pixels in mask, filled in everywhere (normalized convolution)."""
    if mask.sum() < 20:
        return None
    h, w = mask.shape
    sw, sh = max(4, round(w * low / max(h, w))), max(4, round(h * low / max(h, w)))
    im = cv2.resize(img.astype(np.float32), (sw, sh), interpolation=cv2.INTER_AREA)
    m = cv2.resize(mask.astype(np.float32), (sw, sh), interpolation=cv2.INTER_AREA)
    m = np.where(m > 0.6, m, 0)
    out = np.zeros_like(im)
    filled = np.zeros((sh, sw), bool)
    for sigma in (low * 0.04, low * 0.1, low * 0.25, low * 0.6, low * 2.0):
        den = cv2.GaussianBlur(m, (0, 0), sigma)
        num = cv2.GaussianBlur(im * m[..., None], (0, 0), sigma)
        ok = (den > 0.02) & ~filled
        out[ok] = num[ok] / den[ok, None]
        filled |= ok
        if filled.all():
            break
    if not filled.all():
        out[~filled] = im[m > 0].mean(0) if (m > 0).any() else 200
    out = cv2.GaussianBlur(out, (0, 0), low * 0.02)
    return cv2.resize(out, (w, h), interpolation=cv2.INTER_LINEAR)


def _drawn(c: np.ndarray) -> np.ndarray:
    """Soften colours a little toward warm paper, like the sample rooms."""
    paper = np.array([250, 246, 238], np.float32)
    l = (c * np.array([0.299, 0.587, 0.114], np.float32)).sum(-1, keepdims=True)
    return np.clip((l + (c - l) * 0.85) * 0.9 + paper * 0.1, 0, 255)


def _hex(c) -> str:
    r, g, b = (int(round(float(v))) for v in c)
    return f"#{r:02x}{g:02x}{b:02x}"


def _rings(mask: np.ndarray, w: int, h: int) -> list[list[list[float]]]:
    cs, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    out = []
    for c in cs:
        if cv2.contourArea(c) < 6:
            continue
        c = cv2.approxPolyDP(c, 0.7, True).reshape(-1, 2)
        if len(c) >= 3:
            out.append([[round(float(x) / w, 4), round(float(y) / h, 4)] for x, y in c])
    return out


def build(rgb_small: np.ndarray, labels: np.ndarray, names: list[str]) -> dict:
    """The scene from a photo at the analysis size and its label map (same size)."""
    h, w = labels.shape
    role, kind = _roles(labels, names)
    k = max(3, round(max(h, w) / 160)) | 1
    role = cv2.morphologyEx(role, cv2.MORPH_OPEN, np.ones((k, k), np.uint8))  # drop specks

    floor = _edge_line(_contacts(role, WALL, FLOOR, bottom_most=False), w, h, floor=True)
    if floor is None and (role == FLOOR).any():
        tops = [np.nonzero(role[:, x] == FLOOR)[0] for x in range(w)]
        tops = [t[0] for t in tops if len(t) > h * 0.05]
        if len(tops) > w * 0.1:
            floor = np.full(w, float(np.median(tops)), np.float32)
    ceiling = _edge_line(_contacts(role, CEILING, WALL, bottom_most=True), w, h, floor=False)
    if ceiling is None and (role == CEILING).any():
        bots = [np.nonzero(role[:, x] == CEILING)[0] for x in range(w)]
        bots = [b[-1] + 1 for b in bots if len(b) > h * 0.04]
        if len(bots) > w * 0.1:
            ceiling = np.full(w, float(np.median(bots)), np.float32)
    if ceiling is not None and floor is not None:
        ceiling = np.minimum(ceiling, floor - 2)

    ys = np.arange(h, dtype=np.float32)[:, None]
    fl = floor[None, :] if floor is not None else np.full((1, w), float(h))
    ce = ceiling[None, :] if ceiling is not None else np.full((1, w), -1.0)
    struct = np.where(ys < ce, CEILING, np.where(ys < fl, WALL, FLOOR)).astype(np.uint8)

    # The empty room: each surface filled from its own visible pixels, things taken out.
    img = rgb_small.astype(np.float32)
    shell = np.zeros_like(img)
    erode = np.ones((5, 5), np.uint8)
    defaults = {WALL: (226, 220, 208), FLOOR: (176, 140, 104), CEILING: (240, 238, 232)}
    colours = {}
    for r in (WALL, FLOOR, CEILING):
        area = struct == r
        if not area.any():
            continue
        src = cv2.erode(((role == r) & area).astype(np.uint8), erode) > 0
        f = _field(img, src)
        if f is None:
            f = np.broadcast_to(np.array(defaults[r], np.float32), img.shape).copy()
        f = _drawn(f)
        shell[area] = f[area]
        colours[r] = _hex(f[area].mean(0))
    ok, buf = cv2.imencode(".jpg", cv2.cvtColor(np.clip(shell, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 88])

    # Each thing: same kind of pixels joined up, small specks dropped.
    thing = role == 0
    lab = np.where(thing, labels, -1)
    objects = []
    min_area = h * w * 0.0015
    close = np.ones((k * 2 + 1, k * 2 + 1), np.uint8)
    view_mask = np.zeros((h, w), bool)
    for c in np.unique(lab[lab >= 0]):
        if kind.get(int(c)) == "view":
            view_mask |= lab == c
    for c in np.unique(lab[lab >= 0]):
        kd = kind.get(int(c), "thing")
        if kd == "view":
            continue
        m = cv2.morphologyEx((lab == c).astype(np.uint8), cv2.MORPH_CLOSE, close)
        n, cc, stats, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
        for i in range(1, n):
            if stats[i, cv2.CC_STAT_AREA] < min_area:
                continue
            part = cc == i
            if names[int(c)].strip().lower() == "windowpane" and view_mask.any():
                grown = cv2.dilate(part.astype(np.uint8), close, iterations=2) > 0
                part = part | (view_mask & grown)
                view_mask &= ~part
            objects.append((kd, int(c), part))
    # What's left of the view outside, as plain (unlisted) shapes.
    n, cc, stats, _ = cv2.connectedComponentsWithStats(view_mask.astype(np.uint8), connectivity=8)
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] >= min_area:
            objects.append(("view", -1, cc == i))

    out_objs = []
    for kd, c, part in objects:
        yy, xx = np.nonzero(part)
        x0, x1, y0, y1 = int(xx.min()), int(xx.max()) + 1, int(yy.min()), int(yy.max()) + 1
        grow = cv2.dilate(part.astype(np.uint8), np.ones((3, 3), np.uint8))  # covers the seam
        rings = _rings(grow, w, h)
        if not rings:
            continue
        col = np.median(rgb_small[part], axis=0)
        base = floor[min(w - 1, (x0 + x1) // 2)] if floor is not None else float(h)
        out_objs.append({
            "name": pretty(names[c]) if c >= 0 else "View outside",
            "kind": kd,
            "rings": rings,
            "box": [round(x0 / w, 4), round(y0 / h, 4), round(x1 / w, 4), round(y1 / h, 4)],
            "area": round(float(part.mean()), 5),
            "color": _hex(_drawn(col.astype(np.float32))),
            "onFloor": bool(y1 >= base - h * 0.01),
        })
    order = {"rug": 0, "view": 1, "fixture": 2, "thing": 3}
    out_objs.sort(key=lambda o: (order[o["kind"]] if o["kind"] in ("rug", "view") else 2, o["box"][3]))
    for i, o in enumerate(out_objs):
        o["id"] = i

    def line(y):
        if y is None:
            return None
        xs = np.linspace(0, w - 1, 33)
        return [[round(float(x) / (w - 1), 4), round(float(np.interp(x, np.arange(w), y)) / h, 4)] for x in xs]

    return {
        "width": w,
        "height": h,
        "shell": "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode(),
        "wall": colours.get(WALL, _hex(defaults[WALL])),
        "floorColor": colours.get(FLOOR),
        "floor": line(floor),
        "ceiling": line(ceiling),
        "objects": out_objs,
    }


def analyse(rgb: np.ndarray) -> dict:
    labels, names = segment(rgb)
    small = cv2.resize(rgb, (labels.shape[1], labels.shape[0]), interpolation=cv2.INTER_AREA)
    return build(small, labels, names)
