"""
Photo touch-ups for customer room photos.

- enhance(): light, natural cleanup (noise, white balance, shadow lift, local contrast, gentle sharpening).
- remove_objects(): erase what the customer brushed over and fill it in with LaMa inpainting.

Both take and return RGB uint8 numpy arrays.
"""
from __future__ import annotations

import os
import threading
import urllib.request
from pathlib import Path

import cv2
import numpy as np

LAMA_URL = "https://github.com/enesmsahin/simple-lama-inpainting/releases/download/v0.1.0/big-lama.pt"
LAMA_PATH = Path(os.environ.get("LAMA_MODEL_PATH", Path(__file__).resolve().parent.parent / "models" / "big-lama.pt"))

_model = None
_model_lock = threading.Lock()


def _lama():
    """Load the LaMa TorchScript model once (downloads ~200 MB on first use)."""
    global _model
    with _model_lock:
        if _model is None:
            import torch

            if not LAMA_PATH.exists():
                LAMA_PATH.parent.mkdir(parents=True, exist_ok=True)
                urllib.request.urlretrieve(LAMA_URL, LAMA_PATH)
            _model = torch.jit.load(str(LAMA_PATH), map_location="cpu")
            _model.eval()
    return _model


def _inpaint_region(img: np.ndarray, mask: np.ndarray, pad: int = 160, max_side: int = 1024) -> np.ndarray:
    import torch

    ys, xs = np.where(mask > 0)
    y0, y1 = max(0, ys.min() - pad), min(img.shape[0], ys.max() + pad)
    x0, x1 = max(0, xs.min() - pad), min(img.shape[1], xs.max() + pad)
    crop, mc = img[y0:y1, x0:x1], mask[y0:y1, x0:x1]
    h, w = crop.shape[:2]
    s = min(1.0, max_side / max(h, w))
    nh, nw = max(8, int(h * s) // 8 * 8), max(8, int(w * s) // 8 * 8)
    ci = cv2.resize(crop, (nw, nh), interpolation=cv2.INTER_AREA)
    mi = (cv2.resize(mc, (nw, nh), interpolation=cv2.INTER_NEAREST) > 0).astype(np.float32)
    t = torch.from_numpy(ci).permute(2, 0, 1)[None].float() / 255
    tm = torch.from_numpy(mi)[None, None]
    with torch.no_grad():
        r = _lama()(t, tm)[0].permute(1, 2, 0).clamp(0, 1).numpy()
    r = cv2.resize((r * 255).astype(np.uint8), (w, h), interpolation=cv2.INTER_CUBIC)
    soft = np.clip(cv2.GaussianBlur(mc.astype(np.float32) / 255, (0, 0), 3)[..., None] * 1.5, 0, 1)
    out = img.copy()
    out[y0:y1, x0:x1] = (crop * (1 - soft) + r * soft).astype(np.uint8)
    return out


def remove_objects(img: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """mask: uint8, >0 where the customer brushed. Each separate brushed area is filled on its own,
    which keeps quality high on large photos."""
    m = (mask > 0).astype(np.uint8) * 255
    if m.shape[:2] != img.shape[:2]:
        m = cv2.resize(m, (img.shape[1], img.shape[0]), interpolation=cv2.INTER_NEAREST)
    # grow a little so edges and the object's shadow go too
    k = max(9, int(max(img.shape[:2]) / 200) | 1)
    m = cv2.dilate(m, np.ones((k, k), np.uint8))
    n, labels = cv2.connectedComponents(m)
    out = img
    for i in range(1, n):
        out = _inpaint_region(out, (labels == i).astype(np.uint8) * 255)
    return out


def enhance(img: np.ndarray) -> np.ndarray:
    """Natural-looking cleanup for phone photos of rooms. Adapts to dark photos."""
    bgr = cv2.cvtColor(img, cv2.COLOR_RGB2BGR)
    lum0 = float(cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).mean()) / 255
    dark = lum0 < 0.42
    h = 6 if dark else 3
    bgr = cv2.fastNlMeansDenoisingColored(bgr, None, h, h, 7, 21)
    a = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB).astype(np.float32) / 255

    # White balance from the brightest low-saturation pixels (walls, ceilings, trim)
    hsv = cv2.cvtColor((a * 255).astype(np.uint8), cv2.COLOR_RGB2HSV)
    v, s = hsv[..., 2], hsv[..., 1]
    cand = (s < 60) & (v > np.percentile(v, 70))
    if cand.sum() > 500:
        ref = a[cand].mean(0)
        gain = ref.mean() / np.maximum(ref, 1e-3)
        a = a * (1 + (np.clip(gain, 0.8, 1.25) - 1) * (0.8 if dark else 0.5))

    if dark:
        a = np.clip(a * 1.08, 0, 1)
    lum = a.mean(2, keepdims=True)
    a = np.clip(a + (0.2 if dark else 0.09) * (1 - lum) ** 2 * lum * 2.2, 0, 1)

    u8 = (a * 255).astype(np.uint8)
    lab = cv2.cvtColor(u8, cv2.COLOR_RGB2LAB)
    L = lab[..., 0]
    cl = cv2.createCLAHE(clipLimit=1.6, tileGridSize=(8, 8)).apply(L)
    kk = 0.15 if dark else 0.4
    lab[..., 0] = cv2.addWeighted(L, 1 - kk, cl, kk, 0)
    labf = lab.astype(np.float32)
    labf[..., 1:] = 128 + (labf[..., 1:] - 128) * 1.06
    u8 = cv2.cvtColor(np.clip(labf, 0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB)
    amt = 0.12 if dark else 0.25
    return cv2.addWeighted(u8, 1 + amt, cv2.GaussianBlur(u8, (0, 0), 1.6), -amt, 0)
