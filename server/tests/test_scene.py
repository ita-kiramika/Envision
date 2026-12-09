"""Room drawing: from a label map, find the wall/floor line, an empty-room picture and each thing."""
import base64
import os
import time
import urllib.request

import cv2
import numpy as np
import pytest

from app import scene

NAMES = ["wall", "floor", "ceiling", "sofa", "windowpane", "sky", "rug", "lamp", "painting", "tree"]
I = {n: i for i, n in enumerate(NAMES)}


def fake_room(w=640, h=480):
    """A corner room: two walls meeting at x=400, floor below a bent line, ceiling strip, plus things."""
    xs = np.arange(w)
    floor_y = np.where(xs < 400, 300 + (400 - xs) * 0.15, 300 + (xs - 400) * 0.25)
    ceil_y = np.where(xs < 400, 40 - (400 - xs) * 0.05, 40 - (xs - 400) * 0.08)
    ys = np.arange(h)[:, None]
    lab = np.where(ys < ceil_y[None], I["ceiling"], np.where(ys < floor_y[None], I["wall"], I["floor"])).astype(np.int32)
    rgb = np.zeros((h, w, 3), np.uint8)
    rgb[lab == I["wall"]] = (215, 200, 180)
    rgb[lab == I["floor"]] = (150, 110, 80)
    rgb[lab == I["ceiling"]] = (245, 245, 240)
    # rug on the floor, a sofa standing on the floor, a lamp, a window with sky and a tree, a painting
    lab[400:450, 150:450] = I["rug"]; rgb[400:450, 150:450] = (180, 60, 60)
    lab[250:380, 100:300] = I["sofa"]; rgb[250:380, 100:300] = (90, 40, 40)
    lab[200:330, 520:540] = I["lamp"]; rgb[200:330, 520:540] = (30, 30, 30)
    lab[90:200, 430:600] = I["windowpane"]; rgb[90:200, 430:600] = (230, 230, 230)
    lab[100:150, 440:590] = I["sky"]; rgb[100:150, 440:590] = (150, 190, 240)
    lab[150:190, 450:520] = I["tree"]; rgb[150:190, 450:520] = (60, 120, 60)
    lab[100:170, 150:260] = I["painting"]; rgb[100:170, 150:260] = (40, 80, 160)
    return rgb, lab, floor_y, ceil_y


def test_build_finds_walls_floor_and_things():
    rgb, lab, floor_y, ceil_y = fake_room()
    s = scene.build(rgb, lab, NAMES)
    h, w = lab.shape

    # wall/floor line follows the corner within a few pixels
    pts = np.array(s["floor"])
    xs, ys = pts[:, 0] * (w - 1), pts[:, 1] * h
    err = np.abs(ys - np.interp(xs, np.arange(w), floor_y))
    assert np.median(err) < 3 and err.max() < 8, err
    cpts = np.array(s["ceiling"])
    cerr = np.abs(cpts[:, 1] * h - np.interp(cpts[:, 0] * (w - 1), np.arange(w), ceil_y))
    assert np.median(cerr) < 4, cerr

    names = [o["name"] for o in s["objects"]]
    for n in ("Sofa", "Rug", "Lamp", "Window", "Picture"):
        assert n in names, names
    assert "Sky" not in names and "Tree" not in names  # seen through the window, joined to it
    assert names[0] == "Rug"  # rugs drawn first
    sofa = next(o for o in s["objects"] if o["name"] == "Sofa")
    assert sofa["kind"] == "thing" and sofa["onFloor"]
    assert next(o for o in s["objects"] if o["name"] == "Window")["kind"] == "fixture"
    assert not next(o for o in s["objects"] if o["name"] == "Picture")["onFloor"]
    x0, y0, x1, y1 = sofa["box"]
    assert abs(x0 - 100 / w) < 0.02 and abs(y1 - 380 / h) < 0.02

    # empty room: where the sofa was is now wall/floor colour, not dark red
    shell = cv2.imdecode(np.frombuffer(base64.b64decode(s["shell"].split(",", 1)[1]), np.uint8), cv2.IMREAD_COLOR)[..., ::-1]
    assert shell.shape[:2] == (h, w)
    patch = shell[260:290, 150:250].reshape(-1, 3).mean(0)
    assert np.abs(patch - (215, 200, 180)).max() < 30, patch
    assert [o["id"] for o in s["objects"]] == list(range(len(s["objects"])))


def test_build_with_no_floor_in_view():
    lab = np.full((300, 400), I["wall"], np.int32)
    lab[100:200, 100:300] = I["painting"]
    rgb = np.full((300, 400, 3), 200, np.uint8)
    s = scene.build(rgb, lab, NAMES)
    assert s["floor"] is None and s["ceiling"] is None
    assert [o["name"] for o in s["objects"]] == ["Picture"]


def test_endpoint_with_stub_model(monkeypatch):
    from fastapi.testclient import TestClient
    from app import main

    rgb, lab, _, _ = fake_room()
    monkeypatch.setattr(scene, "segment", lambda img: (lab, NAMES))
    main._hits.clear()
    c = TestClient(main.app)
    jpg = cv2.imencode(".jpg", rgb[..., ::-1])[1].tobytes()
    r = c.post("/api/scene", files={"photo": ("r.jpg", jpg, "image/jpeg")})
    assert r.status_code == 200
    j = r.json()
    assert j["shell"].startswith("data:image/jpeg;base64,") and len(j["objects"]) >= 5


def test_endpoint_says_so_when_model_fails(monkeypatch):
    from fastapi.testclient import TestClient
    from app import main

    def boom(img):
        raise RuntimeError("no model")

    monkeypatch.setattr(scene, "segment", boom)
    main._hits.clear()
    c = TestClient(main.app)
    jpg = cv2.imencode(".jpg", np.full((100, 100, 3), 200, np.uint8))[1].tobytes()
    assert c.post("/api/scene", files={"photo": ("r.jpg", jpg, "image/jpeg")}).status_code == 503


# Real photos (public domain, WordPress Photo Directory) through the real model. Only where
# SCENE_PROBE=1, since it downloads the model; prints what it found so a person can judge it.
PHOTOS = {
    "two-sofas": "https://pd.w.org/2025/11/9026914164ef358b2.44211989.jpg",
    "wicker": "https://pd.w.org/2026/03/84869bc07bc7060a2.85952372.jpg",
    "shelves": "https://pd.w.org/2024/05/675663dc4e5009040.27090676.jpg",
}


@pytest.mark.skipif(os.environ.get("SCENE_PROBE") != "1", reason="downloads the model and photos")
@pytest.mark.parametrize("name", list(PHOTOS))
def test_probe_real_photo(name, tmp_path):
    data = urllib.request.urlopen(urllib.request.Request(PHOTOS[name], headers={"User-Agent": "envision-ci"}), timeout=60).read()
    rgb = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)[..., ::-1]
    scene._load()
    t = time.time()
    labels, names = scene.segment(rgb)
    t_seg = time.time() - t
    small = cv2.resize(rgb, (labels.shape[1], labels.shape[0]), interpolation=cv2.INTER_AREA)
    t = time.time()
    s = scene.build(small, labels, names)
    t_build = time.time() - t
    print(f"\n== {name}: photo {rgb.shape[1]}x{rgb.shape[0]}, labels {labels.shape[1]}x{labels.shape[0]}, segment {t_seg:.1f}s, build {t_build:.2f}s")
    found, counts = np.unique(labels, return_counts=True)
    top = sorted(zip(counts, found), reverse=True)[:14]
    print("classes:", ", ".join(f"{names[c]} {n / labels.size:.0%}" for n, c in top))
    sym = {}
    chars = ".#=-^abcdefghijklmnopqrstuvwxyz0123456789"
    for _, c in top:
        n = names[c]
        sym[c] = {"wall": "#", "floor": "=", "ceiling": "^"}.get(n, chars[4 + len(sym)] if len(sym) < 36 else "?")
    print("key:", ", ".join(f"{v}={names[k]}" for k, v in sym.items()))
    gh, gw = 36, 72
    for y in range(gh):
        row = labels[int((y + 0.5) * labels.shape[0] / gh)]
        print("".join(sym.get(int(row[int((x + 0.5) * labels.shape[1] / gw)]), ".") for x in range(gw)))
    print("floor line:", s["floor"] and [p[1] for p in s["floor"][::4]])
    print("ceiling line:", s["ceiling"] and [p[1] for p in s["ceiling"][::4]])
    for o in s["objects"]:
        print(f"  {o['id']:2d} {o['name']:<16} {o['kind']:<8} area {o['area']:.1%} box {o['box']} floor={o['onFloor']} rings={len(o['rings'])} pts={sum(len(r) for r in o['rings'])}")
    out = os.environ.get("SCENE_OUT")
    if out:
        os.makedirs(out, exist_ok=True)
        open(os.path.join(out, f"{name}.json"), "w").write(__import__("json").dumps(s))
    assert s["objects"]
