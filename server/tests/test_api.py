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
    assert client.get("/api/health").json() == {"ok": True}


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
