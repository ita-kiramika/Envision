import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client():
    from app import main

    main._hits.clear()
    return TestClient(main.app)


def _jpg(img):
    return cv2.imencode(".jpg", img)[1].tobytes()


def _room():
    """A plain wall + shelf with a dark 'vase' on it."""
    img = np.full((600, 800, 3), 225, np.uint8)
    img[420:440] = (40, 70, 110)  # shelf (BGR)
    cv2.rectangle(img, (350, 250), (430, 420), (30, 30, 30), -1)  # vase
    return img


def test_health(client):
    assert client.get("/api/health").json()["ok"] is True


def test_enhance_returns_same_size_jpeg(client):
    r = client.post("/api/enhance", files={"photo": ("a.jpg", _jpg(_room()), "image/jpeg")})
    assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg"
    out = cv2.imdecode(np.frombuffer(r.content, np.uint8), cv2.IMREAD_COLOR)
    assert out.shape == (600, 800, 3)


def test_remove_erases_brushed_object(client):
    mask = np.zeros((600, 800), np.uint8)
    cv2.rectangle(mask, (345, 245), (435, 418), 255, -1)
    r = client.post(
        "/api/remove",
        files={"photo": ("a.jpg", _jpg(_room()), "image/jpeg"), "mask": ("m.png", cv2.imencode(".png", mask)[1].tobytes(), "image/png")},
    )
    assert r.status_code == 200
    out = cv2.imdecode(np.frombuffer(r.content, np.uint8), cv2.IMREAD_COLOR)
    # the vase area should now look like the wall, not near-black
    assert out[300:400, 370:410].mean() > 150


def test_remove_needs_a_mask(client):
    empty = cv2.imencode(".png", np.zeros((600, 800), np.uint8))[1].tobytes()
    r = client.post("/api/remove", files={"photo": ("a.jpg", _jpg(_room()), "image/jpeg"), "mask": ("m.png", empty, "image/png")})
    assert r.status_code == 400


def _png(m):
    return cv2.imencode(".png", m)[1].tobytes()


def _vase_mask():
    m = np.zeros((600, 800), np.uint8)
    cv2.circle(m, (390, 335), 110, 255, -1)  # a loose circle around the vase
    return m


def test_edit_removes_circled_area(client):
    r = client.post(
        "/api/edit",
        files=[("photo", ("a.jpg", _jpg(_room()), "image/jpeg")), ("masks", ("m0.png", _png(_vase_mask()), "image/png"))],
        data={"notes": '["Remove it"]'},
    )
    assert r.status_code == 200
    out = cv2.imdecode(np.frombuffer(r.content, np.uint8), cv2.IMREAD_COLOR)
    assert out[300:400, 370:410].mean() > 150


def test_edit_written_change_is_off_without_key(client, monkeypatch):
    monkeypatch.delenv("FAL_KEY", raising=False)
    r = client.post(
        "/api/edit",
        files=[("photo", ("a.jpg", _jpg(_room()), "image/jpeg")), ("masks", ("m0.png", _png(_vase_mask()), "image/png"))],
        data={"notes": '["make this a green plant"]'},
    )
    assert r.status_code == 501


def test_edit_written_change_uses_generative(client, monkeypatch):
    from app import generative

    monkeypatch.setenv("FAL_KEY", "test")
    calls = []

    def fake(crop, mask, prompt):
        calls.append(prompt)
        out = crop.copy()
        out[mask > 0] = (0, 200, 0)
        return out

    monkeypatch.setattr(generative, "_call_fal", fake)
    r = client.post(
        "/api/edit",
        files=[("photo", ("a.jpg", _jpg(_room()), "image/jpeg")), ("masks", ("m0.png", _png(_vase_mask()), "image/png"))],
        data={"notes": '["make this a green plant"]'},
    )
    assert r.status_code == 200 and calls and "green plant" in calls[0]
    out = cv2.cvtColor(cv2.imdecode(np.frombuffer(r.content, np.uint8), cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB)
    assert out[320:350, 380:400, 1].mean() > 150  # green in the middle of the circle
    assert abs(int(out[50, 50].mean()) - 225) < 8  # rest of the photo untouched


def test_is_removal():
    from app.generative import is_removal

    assert is_removal("") and is_removal("Remove it") and is_removal("get rid of the lamp")
    assert not is_removal("paint the wall white")


def test_cutout_rejects_other_hosts(client):
    r = client.post("/api/cutout", json={"image_url": "https://example.com/a.jpg"})
    assert r.status_code == 400


def test_wall_art_is_found_and_straightened():
    from app.cutout import make_wall_cutout

    img = np.full((900, 1200, 3), (205, 215, 225), np.uint8)
    cv2.rectangle(img, (150, 520), (1050, 760), (60, 60, 110), -1)  # a sofa
    art = np.zeros((400, 300, 3), np.uint8)
    art[20:380, 20:280] = 240
    cv2.circle(art, (150, 200), 80, (40, 90, 200), -1)
    M = cv2.getPerspectiveTransform(np.float32([[0, 0], [300, 0], [300, 400], [0, 400]]), np.float32([[480, 90], [700, 120], [700, 450], [480, 480]]))
    m = cv2.warpPerspective(np.full((400, 300), 255, np.uint8), M, (1200, 900))
    img[m > 0] = cv2.warpPerspective(art, M, (1200, 900))[m > 0]
    out, how = make_wall_cutout(_jpg(img), 600, 0.75)
    d = cv2.imdecode(np.frombuffer(out, np.uint8), cv2.IMREAD_UNCHANGED)
    assert how == "rectangle"
    assert abs(d.shape[1] / d.shape[0] - 0.75) < 0.05  # straightened to the listing's shape
    assert d[d.shape[0] // 2, d.shape[1] // 2, :3].mean() < 180  # the orange circle is in the middle


def test_drop_specks_keeps_sets_and_drops_crumbs():
    from app.cutout import _drop_specks

    a = np.zeros((200, 400), np.uint8)
    a[50:150, 20:100] = 255  # cup 1
    a[60:150, 150:220] = 255  # cup 2, a bit smaller: kept
    a[10:14, 300:304] = 255  # a crumb: dropped
    out = _drop_specks(a)
    assert out[100, 60] == 255 and out[100, 180] == 255 and out[12, 302] == 0


def test_box_cutout_rejects_tiny_boxes():
    from app.cutout import make_box_cutout

    img = np.full((300, 300, 3), 200, np.uint8)
    try:
        make_box_cutout(_jpg(img), [[0.5, 0.5, 0.505, 0.9]])
    except ValueError as e:
        assert "too small" in str(e)
    else:
        raise AssertionError("expected a ValueError")


def test_box_crop_cuts_wall_art_to_the_box():
    import io
    from PIL import Image
    from app import cutout

    img = Image.new("RGB", (400, 300), "white")
    buf = io.BytesIO(); img.save(buf, "PNG")
    out = Image.open(io.BytesIO(cutout.make_box_crop(buf.getvalue(), [0.25, 0.1, 0.75, 0.9], height=240)))
    assert out.size == (round(200 * 240 / 240), 240)


def test_dark_print_on_dark_backdrop_is_found():
    """A dark print on a near-black backdrop: faint edges, but its colour differs from the backdrop."""
    from app.cutout import make_wall_cutout

    rng = np.random.default_rng(1)
    img = np.full((900, 900, 3), 14, np.uint8)
    art = (rng.integers(25, 60, (500, 400, 3))).astype(np.uint8)  # dark, textured
    art[200:260, 150:250] = (40, 40, 150)  # a dull red patch (BGR)
    img[200:700, 250:650] = art
    out, how = make_wall_cutout(_jpg(img), 500, 0.8)
    d = cv2.imdecode(np.frombuffer(out, np.uint8), cv2.IMREAD_UNCHANGED)
    assert how == "rectangle"
    assert abs(d.shape[1] / d.shape[0] - 0.8) < 0.05
    assert d[:, :, :3].mean() > 25  # the print, not the black backdrop


def test_dark_painting_with_bright_blocks_is_not_cut_to_one_block(monkeypatch):
    """A dark painting shot edge to edge, with bright blocks scattered over it: its dark edges
    look like a plain backdrop, but the blocks are all part of the art, so the photo is the piece."""
    from app import cutout

    rng = np.random.default_rng(2)
    img = rng.integers(18, 40, (900, 640, 3)).astype(np.uint8)  # dark, textured paint
    img[100:260, 280:420] = (60, 70, 200)  # a bright face-like cluster (BGR red)
    img[160:200, 330:380] = (150, 170, 190)
    for y, x in ((40, 60), (300, 80), (420, 500), (600, 200), (700, 450), (800, 90), (520, 300), (150, 560)):
        img[y : y + 50, x : x + 50] = (50, 60, 170)
    img[760:900, 300:640] = (55, 50, 160)  # red rows along the bottom
    face = np.zeros(img.shape[:2], np.uint8)
    face[100:260, 280:420] = 255  # background removal picks out the bright cluster
    monkeypatch.setattr(cutout, "_mask", lambda rgb: face)
    monkeypatch.setattr(cutout, "_best_rectangle", lambda rgb: None)  # as in the real photo
    out, how = cutout.make_wall_cutout(_jpg(img), 450, None)
    d = cv2.imdecode(np.frombuffer(out, np.uint8), cv2.IMREAD_UNCHANGED)
    assert how == "full"
    assert abs(d.shape[1] / d.shape[0] - 640 / 900) < 0.02


def test_painting_that_fills_the_photo_is_used_whole(monkeypatch):
    """A painting shot edge to edge: nothing stands out from a background, so the photo is the piece."""
    from app import cutout

    img = np.zeros((600, 450, 3), np.uint8)
    img[:300] = (20, 30, 25)
    img[300:] = (150, 190, 200)
    monkeypatch.setattr(cutout, "_mask", lambda rgb: np.zeros(rgb.shape[:2], np.uint8))
    out, how = cutout.make_wall_cutout(_jpg(img), 400, None)
    d = cv2.imdecode(np.frombuffer(out, np.uint8), cv2.IMREAD_UNCHANGED)
    assert how == "full" and d.shape[0] == 400 and abs(d.shape[1] - 300) <= 1


def test_room_photo_with_nothing_found_still_fails(monkeypatch):
    """When the listing says the piece is a different shape from the photo, don't pass the whole photo off as the art."""
    from app import cutout

    img = np.zeros((600, 900, 3), np.uint8)
    img[:400] = (200, 210, 220)
    img[400:] = (60, 90, 120)
    monkeypatch.setattr(cutout, "_mask", lambda rgb: np.zeros(rgb.shape[:2], np.uint8))
    with pytest.raises(ValueError):
        cutout.make_wall_cutout(_jpg(img), 400, 0.5)


def test_main_only_drops_a_prop_beside_the_piece_but_keeps_what_touches_it():
    from app.cutout import _main_only

    a = np.zeros((300, 600), np.uint8)
    a[100:280, 100:220] = 255  # vase
    a[40:101, 150:156] = 255  # branch in the vase (touching)
    a[60:280, 400:450] = 255  # wine bottle beside it
    out = _main_only(a)
    assert out[200, 160] == 255 and out[60, 152] == 255 and out[200, 420] == 0


def test_shaped_piece_on_a_wall_is_still_cut_out(monkeypatch):
    """A red plate on a beige wall: its colour doesn't turn up around it, so it's cut out as a shape."""
    from app import cutout

    img = np.full((800, 800, 3), (170, 190, 205), np.uint8)  # beige wall (BGR)
    img[600:] = (90, 110, 130)  # floor
    cv2.circle(img, (400, 300), 120, (40, 50, 190), -1)
    plate = np.zeros(img.shape[:2], np.uint8)
    cv2.circle(plate, (400, 300), 120, 255, -1)
    monkeypatch.setattr(cutout, "_mask", lambda rgb: plate)
    monkeypatch.setattr(cutout, "_on_backdrop", lambda rgb: None)
    monkeypatch.setattr(cutout, "_best_rectangle", lambda rgb: None)
    monkeypatch.setattr(cutout, "_cut", lambda rgb: np.dstack([rgb, plate]))
    out, how = cutout.make_wall_cutout(_jpg(img), 400, 1.0)
    assert how == "shape"


def test_print_with_a_shape_painted_in_it_is_used_whole(monkeypatch):
    """A print shot edge to edge, with a dark object painted in it: background removal finds the
    painted object, but a print is a rectangle, so the photo is the piece."""
    from app import cutout

    img = np.full((800, 800, 3), (150, 190, 210), np.uint8)
    img[:350] = (30, 60, 50)
    img[380:500, 330:470] = (120, 120, 120)
    thing = np.zeros(img.shape[:2], np.uint8)
    thing[380:500, 330:470] = 255
    monkeypatch.setattr(cutout, "_mask", lambda rgb: thing)
    monkeypatch.setattr(cutout, "_best_rectangle", lambda rgb: None)
    out, how = cutout.make_wall_cutout(_jpg(img), 400, None, True)
    assert how == "full"


def test_rectangle_far_from_the_listing_shape_is_not_used(monkeypatch):
    """A white panel on a white wall: the only clear rectangle is the thin shadow beside it. The
    listing says the piece is square, so the strip is passed over and background removal decides."""
    from app import cutout

    img = np.full((800, 800, 3), 235, np.uint8)
    strip = np.float32([[600, 100], [640, 100], [640, 700], [600, 700]])
    panel = np.zeros(img.shape[:2], np.uint8)
    panel[100:700, 100:700] = 255
    monkeypatch.setattr(cutout, "_on_backdrop", lambda rgb: ("rectangle", strip))
    monkeypatch.setattr(cutout, "_best_rectangle", lambda rgb: strip)
    monkeypatch.setattr(cutout, "_mask", lambda rgb: panel)
    out, how = cutout.make_wall_cutout(_jpg(img), 400, 1.0, True)
    d = cv2.imdecode(np.frombuffer(out, np.uint8), cv2.IMREAD_UNCHANGED)
    assert how == "rectangle"
    assert abs(d.shape[1] / d.shape[0] - 1.0) < 0.05


def test_print_hanging_in_a_room_is_cut_to_its_rectangle(monkeypatch):
    """A print found by background removal in a room photo: cut to the rectangle around it, never the whole room."""
    from app import cutout

    img = np.full((800, 1000, 3), (180, 200, 210), np.uint8)
    img[200:600, 300:600] = (40, 90, 160)
    found = np.zeros(img.shape[:2], np.uint8)
    found[200:600, 300:600] = 255
    monkeypatch.setattr(cutout, "_on_backdrop", lambda rgb: None)
    monkeypatch.setattr(cutout, "_best_rectangle", lambda rgb: None)
    monkeypatch.setattr(cutout, "_mask", lambda rgb: found)
    out, how = cutout.make_wall_cutout(_jpg(img), 400, 0.75, True)
    d = cv2.imdecode(np.frombuffer(out, np.uint8), cv2.IMREAD_UNCHANGED)
    assert how == "rectangle"
    assert abs(d.shape[1] / d.shape[0] - 0.75) < 0.05


def test_one_shape_far_from_the_listing_shape_is_not_used(monkeypatch):
    """A square white panel on a white wall with tall blue shapes painted on it: background removal
    finds one tall shape, which is far from the square listing, so the photo is used whole."""
    from app import cutout

    img = np.full((800, 800, 3), (235, 235, 235), np.uint8)
    for x in (250, 400, 550):
        cv2.rectangle(img, (x - 30, 150), (x + 30, 550), (200, 120, 30), -1)
    sail = np.zeros(img.shape[:2], np.uint8)
    cv2.rectangle(sail, (370, 150), (430, 550), 255, -1)
    monkeypatch.setattr(cutout, "_mask", lambda rgb: sail)
    monkeypatch.setattr(cutout, "_on_backdrop", lambda rgb: None)
    monkeypatch.setattr(cutout, "_best_rectangle", lambda rgb: None)
    monkeypatch.setattr(cutout, "_echoed_outside", lambda rgb, m: False)
    out, how = cutout.make_wall_cutout(_jpg(img), 400, 1.0)
    assert how == "full"


def test_framed_ar_card_round_trip(client):
    import io as _io
    import zipfile as _zip

    from PIL import Image as _Image

    b = _io.BytesIO()
    _Image.new("RGBA", (300, 400), (20, 20, 20, 255)).save(b, "PNG")
    r = client.post("/api/ar/card", data={"w": "15", "h": "20"}, files={"image": ("card.png", b.getvalue(), "image/png")})
    assert r.status_code == 200
    cid = r.json()["id"]
    u = client.get(f"/api/ar/card/{cid}.usdz")
    assert u.status_code == 200 and u.headers["content-type"].startswith("model/vnd.usdz")
    assert 'alignment = "vertical"' in _zip.ZipFile(_io.BytesIO(u.content)).read("piece.usda").decode()
    g = client.get(f"/api/ar/card/{cid}.glb")
    assert g.status_code == 200 and g.content[:4] == b"glTF"
    assert client.get("/api/ar/card/nope.usdz").status_code == 404


def test_framed_ar_card_rejects_bad_size(client):
    import io as _io

    from PIL import Image as _Image

    b = _io.BytesIO()
    _Image.new("RGBA", (10, 10)).save(b, "PNG")
    r = client.post("/api/ar/card", data={"w": "900", "h": "20"}, files={"image": ("card.png", b.getvalue(), "image/png")})
    assert r.status_code == 400


def test_corner_crop_straightens_angled_wall_art():
    import io

    from PIL import Image

    from app import cutout

    img = np.full((400, 600, 3), 230, np.uint8)
    quad = np.array([[150, 60], [470, 100], [460, 340], [140, 360]], np.int32)
    cv2.fillPoly(img, [quad], (40, 40, 40))
    box = [v / s for x, y in quad for v, s in ((x, 600), (y, 400))]
    out = Image.open(io.BytesIO(cutout.make_box_crop(_jpg(img), box, height=200, aspect=1.2))).convert("RGB")
    a = np.array(out).astype(int)
    assert abs(out.width / out.height - 1.2) < 0.05
    # all of it is the dark painting, none of the light wall
    assert (np.abs(a - 40).sum(2) < 60).mean() > 0.97


def test_strong_flag_uses_full_model(monkeypatch):
    from app import cutout

    used = []
    monkeypatch.setattr(cutout, "_rembg", lambda: used.append("lite") or "lite")
    monkeypatch.setattr(cutout, "_strong_session", lambda: used.append("full") or "full")
    assert cutout._session_now() == "lite"
    with cutout.strong(True):
        assert cutout._session_now() == "full"
    assert cutout._session_now() == "lite"


def test_wall_box_with_shape_mark_follows_the_edge(client, monkeypatch):
    from app import cutout

    seen = {}
    monkeypatch.setattr(cutout, "fetch_store_image", lambda url: b"raw")
    monkeypatch.setattr(cutout, "make_box_cutout", lambda raw, boxes, height=900: seen.update(boxes=boxes, height=height) or b"webp")
    monkeypatch.setattr(cutout, "make_box_crop", lambda *a, **k: (_ for _ in ()).throw(AssertionError("cropped square")))
    r = client.post("/api/cutout", json={"image_url": "https://static.wixstatic.com/media/a.png", "kind": "wall", "boxes": [[0.1, 0.1, 0.9, 0.9, 1]]})
    assert r.status_code == 200 and r.headers["x-cutout"] == "wall shape"
    assert seen == {"boxes": [[0.1, 0.1, 0.9, 0.9]], "height": 1200}
