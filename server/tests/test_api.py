import io
import json

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    import importlib
    from app import consults, main

    importlib.reload(consults)
    consults.DATA_DIR = tmp_path
    consults.DB_PATH = tmp_path / "consults.db"
    consults.IMG_DIR = tmp_path / "consult-images"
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
    assert client.get("/api/health").json() == {"ok": True}


def test_products(client):
    data = client.get("/api/products").json()
    assert all({"id", "name", "heightIn", "cutout"} <= set(p) for p in data)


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


def test_consult_saved(client):
    from app import consults

    r = client.post(
        "/api/consult",
        data={"name": "Sam", "email": "sam@example.com", "pieces": json.dumps([{"name": "Peach Ranunculus"}]), "preferred_times": "weekday evenings"},
        files={"image": ("arr.jpg", _jpg(_room()), "image/jpeg")},
    )
    body = r.json()
    assert r.status_code == 200 and body["ok"] and body["emailed"] is False
    rows = consults.list_consults()
    assert rows[0]["name"] == "Sam" and rows[0]["pieces"][0]["name"] == "Peach Ranunculus"
    assert (consults.IMG_DIR / rows[0]["image_file"]).exists()


def test_consult_validates_email(client):
    r = client.post("/api/consult", data={"name": "Sam", "email": "nope"})
    assert r.status_code == 400


def test_consult_honeypot(client):
    from app import consults

    client.post("/api/consult", data={"name": "Bot", "email": "b@x.co", "website": "spam"})
    assert consults.list_consults() == []


def test_admin_list_requires_token(client, monkeypatch):
    assert client.get("/api/consults").status_code == 401
    monkeypatch.setenv("ADMIN_TOKEN", "t")
    assert client.get("/api/consults", headers={"Authorization": "Bearer t"}).status_code == 200
