"""Phone AR files: the card is the right real size and the files are well formed."""

import io
import json
import struct
import zipfile

import pytest
from PIL import Image

from app import ar


def _png(w=60, h=120):
    im = Image.new("RGBA", (w, h), (200, 120, 60, 255))
    im.putpixel((0, 0), (0, 0, 0, 0))
    b = io.BytesIO()
    im.save(b, "PNG")
    return b.getvalue()


def _glb_parts(data):
    magic, version, total = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF" and version == 2 and total == len(data)
    jlen, jtype = struct.unpack_from("<I4s", data, 12)
    assert jtype == b"JSON"
    gltf = json.loads(data[20:20 + jlen])
    blen, btype = struct.unpack_from("<I4s", data, 20 + jlen)
    assert btype == b"BIN\0"
    binary = data[28 + jlen:28 + jlen + blen]
    return gltf, binary


@pytest.mark.parametrize("wall", [False, True])
def test_glb_true_size(wall):
    data = ar.build_glb(_png(), 10, 20, wall)
    gltf, binary = _glb_parts(data)
    acc = gltf["accessors"][0]
    width = acc["max"][0] - acc["min"][0]
    height = acc["max"][1] - acc["min"][1]
    assert width == pytest.approx(10 * 0.0254, rel=1e-4)
    assert height == pytest.approx(20 * 0.0254, rel=1e-4)
    assert acc["min"][1] == pytest.approx(-height / 2 if wall else 0, abs=1e-6)
    assert gltf["buffers"][0]["byteLength"] == len(binary)
    for v in gltf["bufferViews"]:
        assert v["byteOffset"] % 4 == 0 and v["byteOffset"] + v["byteLength"] <= len(binary)
    img = gltf["bufferViews"][gltf["images"][0]["bufferView"]]
    png = binary[img["byteOffset"]:img["byteOffset"] + img["byteLength"]]
    assert Image.open(io.BytesIO(png)).mode == "RGBA"
    assert gltf["materials"][0]["alphaMode"] == "MASK"


@pytest.mark.parametrize("wall", [False, True])
def test_usdz_layout(wall):
    data = ar.build_usdz(_png(), 10, 20, wall)
    z = zipfile.ZipFile(io.BytesIO(data))
    names = z.namelist()
    assert names[0].endswith(".usda") and "texture.png" in names
    for info in z.infolist():
        assert info.compress_type == zipfile.ZIP_STORED
        name_len, extra_len = struct.unpack_from("<HH", data, info.header_offset + 26)
        start = info.header_offset + 30 + name_len + extra_len
        assert start % 64 == 0, info.filename
        assert data[start:start + info.file_size] == z.read(info.filename)
    usda = z.read(names[0]).decode()
    assert ("vertical" if wall else "horizontal") in usda
    assert f"{10 * 0.0254 / 2:.5f}" in usda and "@texture.png@" in usda


def test_rejects_other_hosts_and_odd_sizes():
    with pytest.raises(ValueError):
        ar.fetch_cutout("https://example.com/x.png")
    with pytest.raises(ValueError):
        ar.fetch_cutout("http://vqaxbuixddlqwwaubsif.supabase.co/x.png")
    with pytest.raises(ValueError):
        ar.build_glb(_png(), 0, 10)
    with pytest.raises(ValueError):
        ar.build_usdz(_png(), 10, 1000)


def test_texture_is_capped():
    big = io.BytesIO()
    Image.new("RGBA", (3000, 1500)).save(big, "PNG")
    out = Image.open(io.BytesIO(ar.texture_png(big.getvalue())))
    assert max(out.size) <= ar.MAX_SIDE


def test_endpoint(monkeypatch):
    from fastapi.testclient import TestClient

    from app import main

    monkeypatch.setattr(ar, "fetch_cutout", lambda url: _png())
    c = TestClient(main.app)
    r = c.get("/api/ar/piece.glb", params={"img": "https://x/y.webp", "w": 8, "h": 12})
    assert r.status_code == 200 and r.headers["content-type"] == "model/gltf-binary"
    assert r.content[:4] == b"glTF"
    r = c.get("/api/ar/piece.usdz", params={"img": "https://x/y.webp", "w": 8, "h": 12, "wall": 1})
    assert r.status_code == 200 and r.headers["content-type"] == "model/vnd.usdz+zip"
    assert c.get("/api/ar/piece.obj", params={"img": "a", "w": 1, "h": 1}).status_code == 404
    assert c.get("/api/ar/piece.glb", params={"img": "https://x/y.webp", "w": 0, "h": 12}).status_code == 400


def test_flat_piece_lies_on_the_table():
    gltf, _ = _glb_parts(ar.build_glb(_png(), 16, 10, flat=True))
    acc = gltf["accessors"][0]
    assert acc["min"][1] == acc["max"][1] == 0
    assert acc["max"][0] - acc["min"][0] == pytest.approx(16 * 0.0254, rel=1e-4)
    assert acc["max"][2] - acc["min"][2] == pytest.approx(10 * 0.0254, rel=1e-4)
    z = zipfile.ZipFile(io.BytesIO(ar.build_usdz(_png(), 16, 10, flat=True)))
    assert "(0.00000, 1.00000, 0.00000)" in z.read("piece.usda").decode()


def test_usdz_declares_anchoring_schema():
    """AR Quick Look only honours wall anchoring when the anchoring schema is applied."""
    for wall, align in ((True, "vertical"), (False, "horizontal")):
        data = ar.build_usdz(_png(), 10, 20, wall)
        usda = zipfile.ZipFile(io.BytesIO(data)).read("piece.usda").decode()
        assert 'prepend apiSchemas = ["Preliminary_AnchoringAPI"]' in usda
        assert f'uniform token preliminary:planeAnchoring:alignment = "{align}"' in usda
        assert 'uniform token preliminary:anchoring:type = "plane"' in usda


def test_usdz_wall_card_lies_in_the_wall_anchor_plane():
    """Quick Look's wall anchor has Y out of the wall, so the card lies in X-Z, face toward +Y, top toward -Z."""
    usda = ar._usda(0.2, 0.4, wall=True)
    pts = usda.split("point3f[] points = [")[1].split("]")[0]
    corners = [tuple(float(v) for v in c.strip(" ()").split(",")) for c in pts.split("), (")]
    assert all(abs(c[1]) < 1e-9 for c in corners)
    assert {round(c[2], 5) for c in corners} == {0.2, -0.2}
    assert "normal3f[] normals = [(0.00000, 1.00000, 0.00000)" in usda
    assert corners[2][2] < 0 and corners[3][2] < 0  # top of the picture (st v = 1)
    assert 'alignment = "vertical"' in usda
