"""A guess at true size from the room photo alone, so people can skip measuring.

ZoeDepth fine-tuned on NYU Depth v2 indoor rooms (Intel/zoedepth-nyu, MIT licence, fine for
business use) says how far each part of the photo is, in metres. Switched from Depth Anything V2
Metric Indoor Small on Dec 18 because that model's page names no licence (Kiramika's call).

Something Z inches away covers about F * width / Z pixels per inch, where F is the focal length the
model was trained to expect. NYU photos were taken with a Kinect, 518.9 px focal length on 640 px
wide photos, so F = 0.811 of the longer side. The model sizes rooms by what it sees in them, so
using its own F rather than the phone's keeps the two consistent, and photos with no camera details
still work.

What the browser gets back: a small grid of "pixels per inch per pixel of photo width" (multiply by
the photo's width in pixels to get pixels per inch at that spot), plus the metres for checking.
"""
from __future__ import annotations

import os
import threading

import cv2
import numpy as np

MODEL_ID = os.environ.get("SIZE_MODEL", "Intel/zoedepth-nyu")
F = float(os.environ.get("SIZE_FOCAL", "0.811"))  # focal length as a share of the photo's longer side
OUT_W = 48  # grid width sent back
M_TO_IN = 39.3701

_model = None
_proc = None
_lock = threading.Lock()
_run = threading.Lock()


def _load():
    global _model, _proc
    with _lock:
        if _model is None:
            import torch
            from transformers import AutoImageProcessor, AutoModelForDepthEstimation

            torch.set_num_threads(max(1, (os.cpu_count() or 2)))
            _proc = AutoImageProcessor.from_pretrained(MODEL_ID, use_fast=False)  # fast one needs torchvision
            m = AutoModelForDepthEstimation.from_pretrained(MODEL_ID)
            m.eval()
            _model = m
    return _model, _proc


def warm_up() -> None:
    try:
        _load()
    except Exception:  # noqa: BLE001 - the first request will try again
        pass


def metres(rgb: np.ndarray) -> np.ndarray:
    """Distance from the camera in metres for each pixel of the photo."""
    import torch

    h, w = rgb.shape[:2]
    m, proc = _load()
    inputs = proc(images=rgb, return_tensors="pt")
    with _run, torch.inference_mode():
        out = m(**inputs)
    # Removes the padding the processor added and brings the map back to the photo's size.
    d = proc.post_process_depth_estimation(out, source_sizes=[(h, w)])[0]["predicted_depth"]
    return np.asarray(d, np.float32)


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
