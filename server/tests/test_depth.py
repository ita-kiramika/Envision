"""Depth model: a drawn room with known distances should come back with near things nearer."""
import struct

import cv2
import numpy as np
import pytest


def render_room(w=960, h=720):
    """Ray-cast a simple room: floor, walls, ceiling and a side table. Returns (bgr, true distance Z)."""
    f = 0.85 * max(w, h)
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    dx, dy = (xs - w / 2) / f, -(ys - h / 2) / f  # ray direction (dx, dy, 1)
    Z = np.full((h, w), np.inf, np.float32)
    col = np.zeros((h, w, 3), np.float32)

    def hit(t, rgb):
        nonlocal Z
        m = (t > 0) & (t < Z)
        Z = np.where(m, t, Z)
        for c in range(3):
            col[..., c] = np.where(m, rgb[c] if np.ndim(rgb[c]) == 0 else rgb[c], col[..., c])
        return m

    with np.errstate(divide="ignore", invalid="ignore"):
        # back wall z = 5, side walls x = +-2.2, floor y = -1.4, ceiling y = 1.3
        t = np.full_like(Z, 5.0); x, y = dx * t, dy * t
        m = (abs(x) < 2.2) & (y > -1.4) & (y < 1.3)
        hit(np.where(m, t, -1), (200, 205, 210))
        for sx in (-2.2, 2.2):
            t = sx / dx; y = dy * t
            hit(np.where((t > 0) & (t < 5) & (y > -1.4) & (y < 1.3), t, -1), (185, 192, 198))
        t = -1.4 / dy; x = dx * t
        plank = ((np.floor((x + 3) / 0.18)).astype(int) % 2) * 18
        hit(np.where((dy < 0) & (abs(x) < 2.2) & (t < 5), t, -1), (60 + plank, 95 + plank, 140 + plank))
        t = 1.3 / dy
        hit(np.where((dy > 0) & (t < 5), t, -1), (235, 236, 238))
        # side table: top at y = -0.65, front face z = 2.6, x from -0.5 to 0.5, depth 0.5
        t = -0.65 / dy; x, z = dx * t, t
        hit(np.where((dy < 0) & (abs(x) < 0.5) & (z > 2.6) & (z < 3.1), t, -1), (55, 75, 95))
        t = np.full_like(Z, 2.6); x, y = dx * t, dy * t
        hit(np.where((abs(x) < 0.5) & (y < -0.65) & (y > -1.4), t, -1), (40, 55, 72))
    noise = np.random.default_rng(1).normal(0, 3, col.shape)
    return np.clip(col + noise, 0, 255).astype(np.uint8), Z


@pytest.fixture(scope="module")
def client():
    from fastapi.testclient import TestClient
    from app import main

    main._hits.clear()
    return TestClient(main.app)


def unpack(b):
    w, h, lo, hi = struct.unpack("<IIff", b[:16])
    q = np.frombuffer(b[16:], "<u2").reshape(h, w).astype(np.float32)
    return lo + q / 65535 * (hi - lo)


def test_depth_endpoint_puts_near_things_nearer(client):
    img, Z = render_room()
    r = client.post("/api/depth", files={"photo": ("room.jpg", cv2.imencode(".jpg", img)[1].tobytes(), "image/jpeg")})
    assert r.status_code == 200, r.text
    d = unpack(r.content)
    assert d.shape == (144, 192)
    Zs = cv2.resize(np.where(np.isfinite(Z), Z, 5.0), (192, 144), interpolation=cv2.INTER_NEAREST)
    near_floor = d[132:142, 10:55].mean()  # floor close to the camera
    back_wall = d[55:70, 70:120].mean()
    assert near_floor > back_wall

    # How well the map follows true inverse distance, and its shift, for tuning the web app.
    inv = 1 / Zs.ravel()
    A = np.stack([inv, np.ones_like(inv)], 1)
    (a, b), *_ = np.linalg.lstsq(A, d.ravel(), rcond=None)
    pred = A @ np.array([a, b])
    r2 = 1 - ((d.ravel() - pred) ** 2).sum() / ((d.ravel() - d.mean()) ** 2).sum()
    print(f"\nDEPTH-FIT a={a:.3f} b={b:.3f} r2={r2:.3f} dmin={d.min():.3f} dmax={d.max():.3f} shift_frac={(b - d.min()) / (d.max() - d.min()):.3f}")
    for name, (y, x) in {"table_top": (109, 96), "table_front": (125, 96), "back_wall": (60, 96), "floor_near": (140, 30), "floor_mid": (122, 30), "left_wall": (60, 12)}.items():
        print(f"DEPTH-PT {name} Z={Zs[y, x]:.2f} d={d[y, x]:.3f}")
    assert r2 > 0.5
