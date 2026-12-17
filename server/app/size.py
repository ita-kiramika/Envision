"""A guess at true size from the room photo alone, so people can skip measuring.

Depth Anything V2 Metric Indoor Small (depth-anything/Depth-Anything-V2-Metric-Indoor-Small-hf) says
how far each part of the photo is, in metres. It is the Apache-2.0 Small model fine-tuned on indoor
scenes; its own page names no licence, so confirm that before relying on it for good.

Something Z inches away covers about F * width / Z pixels per inch, where F is the focal length the
model was trained to expect (its training photos were 60 degrees across, so F = 0.866 of the width).
The model sizes rooms by what it sees in them, so using its own F rather than the phone's keeps the
two consistent, and photos with no camera details still work.

What the browser gets back: a small grid of "pixels per inch per pixel of photo width" (multiply by
the photo's width in pixels to get pixels per inch at that spot), plus the metres for checking.
"""
from __future__ import annotations

import os
import threading

import cv2
import numpy as np

MODEL_ID = os.environ.get("SIZE_MODEL", "depth-anything/Depth-Anything-V2-Metric-Indoor-Small-hf")
F = float(os.environ.get("SIZE_FOCAL", "0.866"))  # focal length as a share of the photo's longer side
SIDE = 518  # the model's input size (short side), multiples of 14
OUT_W = 48  # grid width sent back
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)
M_TO_IN = 39.3701

_model = None
_lock = threading.Lock()
_run = threading.Lock()


def _load():
    global _model
    with _lock:
        if _model is None:
            import torch
            from transformers import AutoModelForDepthEstimation

            torch.set_num_threads(max(1, (os.cpu_count() or 2)))
            m = AutoModelForDepthEstimation.from_pretrained(MODEL_ID)
            m.eval()
            _model = m
    return _model


def warm_up() -> None:
    try:
        _load()
    except Exception:  # noqa: BLE001 - the first request will try again
        pass


def metres(rgb: np.ndarray) -> np.ndarray:
    """Distance from the camera in metres for each pixel of a smaller copy of the photo."""
    import torch

    h, w = rgb.shape[:2]
    k = SIDE / min(h, w)
    iw, ih = max(14, round(w * k / 14) * 14), max(14, round(h * k / 14) * 14)
    x = cv2.resize(rgb, (iw, ih), interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC).astype(np.float32) / 255.0
    x = ((x - MEAN) / STD).transpose(2, 0, 1)[None]
    m = _load()
    with _run, torch.inference_mode():
        out = m(pixel_values=torch.from_numpy(np.ascontiguousarray(x))).predicted_depth
    return np.asarray(out[0], np.float32)


def grid(z: np.ndarray, aspect: float, out_w: int = OUT_W) -> np.ndarray:
    """Shrink a metres map to out_w wide (median of each cell), keeping the photo's shape."""
    out_h = max(1, round(out_w / aspect))
    zh, zw = z.shape
    g = np.zeros((out_h, out_w), np.float32)
    for j in range(out_h):
        y0, y1 = j * zh // out_h, max(j * zh // out_h + 1, (j + 1) * zh // out_h)
        for i in range(out_w):
            x0, x1 = i * zw // out_w, max(i * zw // out_w + 1, (i + 1) * zw // out_w)
            g[j, i] = float(np.median(z[y0:y1, x0:x1]))
    return g


def ppi_share(z_m: np.ndarray, w: int, h: int, focal: float = F) -> np.ndarray:
    """Pixels per inch at each cell, as a share of the photo's width in pixels."""
    f_px = focal * max(w, h)
    z_in = np.maximum(z_m, 0.2) * M_TO_IN
    return (f_px / z_in) / w


def estimate(rgb: np.ndarray) -> dict:
    h, w = rgb.shape[:2]
    z = grid(metres(rgb), w / h)
    p = ppi_share(z, w, h)
    return {
        "w": int(z.shape[1]),
        "h": int(z.shape[0]),
        "ppi": [round(float(v), 6) for v in p.ravel()],
        "metres": [round(float(v), 3) for v in z.ravel()],
        "focal": F,
        "model": MODEL_ID,
    }
