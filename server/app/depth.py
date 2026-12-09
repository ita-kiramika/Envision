"""How far each part of a room photo is from the camera, for sizing pieces as they move back.

Depth Anything V2 Small (Apache-2.0 licence) runs on the free CPU server in about a second.
It gives relative inverse depth ("disparity"): bigger means closer, up to an unknown scale and
shift, which the web app settles with the customer's own measurement.
The model downloads on first use (about 100 MB) and is kept for the life of the server.
"""
from __future__ import annotations

import os
import struct
import threading
import urllib.request

import cv2
import numpy as np

MODEL_URL = os.environ.get(
    "DEPTH_MODEL_URL",
    "https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/model.onnx",
)
MODEL_PATH = os.path.expanduser(os.environ.get("DEPTH_MODEL_PATH", "~/.cache/envision/depth-anything-v2-small.onnx"))
SIDE = 518  # the model's own input size (a multiple of its 14-pixel patches)
OUT_W = 192  # width of the map sent back; enough for sizing, small to send
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)

_session = None
_lock = threading.Lock()
_run = threading.Lock()  # one run at a time on the small server


def _download() -> None:
    os.makedirs(os.path.dirname(MODEL_PATH), exist_ok=True)
    tmp = MODEL_PATH + ".part"
    with urllib.request.urlopen(MODEL_URL, timeout=120) as r, open(tmp, "wb") as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)
    os.replace(tmp, MODEL_PATH)


def _sess():
    global _session
    with _lock:
        if _session is None:
            import onnxruntime as ort

            if not os.path.exists(MODEL_PATH):
                _download()
            opts = ort.SessionOptions()
            opts.intra_op_num_threads = max(1, (os.cpu_count() or 2) - 1)
            _session = ort.InferenceSession(MODEL_PATH, opts, providers=["CPUExecutionProvider"])
    return _session


def warm_up() -> None:
    try:
        _sess()
    except Exception:  # noqa: BLE001 - the first request will try again
        pass


def estimate(rgb: np.ndarray) -> np.ndarray:
    """Relative inverse depth for an RGB photo, OUT_W wide and the photo's shape. Bigger = closer."""
    h, w = rgb.shape[:2]
    # Keep the shape: scale the longer side to SIDE, round both to multiples of 14.
    k = SIDE / max(h, w)
    iw, ih = max(14, round(w * k / 14) * 14), max(14, round(h * k / 14) * 14)
    x = cv2.resize(rgb, (iw, ih), interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC).astype(np.float32) / 255.0
    x = ((x - MEAN) / STD).transpose(2, 0, 1)[None]
    s = _sess()
    with _run:
        out = s.run(None, {s.get_inputs()[0].name: x})[0]
    d = np.asarray(out, np.float32).reshape(out.shape[-2], out.shape[-1])
    oh = max(1, round(OUT_W * h / w))
    return cv2.resize(d, (OUT_W, oh), interpolation=cv2.INTER_AREA)


def pack(d: np.ndarray) -> bytes:
    """Small binary for the browser: width, height (uint32), min, max (float32), then uint16 values."""
    lo, hi = float(d.min()), float(d.max())
    q = np.zeros_like(d, np.uint16) if hi <= lo else np.round((d - lo) / (hi - lo) * 65535).astype("<u2")
    return struct.pack("<IIff", d.shape[1], d.shape[0], lo, hi) + q.tobytes()
