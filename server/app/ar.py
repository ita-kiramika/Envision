"""Phone AR files for one piece: a flat "card" of the cutout at true size.

Android opens a .glb in Scene Viewer and iPhones open a .usdz in AR Quick Look. Both are
built here from the piece's cutout and its real width and height, so no 3D models are needed.
The card stands upright on the floor or a table, or hangs on a wall for wall pieces.
"""

from __future__ import annotations

import io
import json
import os
import struct
import urllib.parse
import urllib.request
import zipfile

from PIL import Image

INCH = 0.0254
MAX_SIDE = 1024
# Framed cards made in the browser: kept a short while so the phone's AR viewer can fetch them.
CARD_MAX_SIDE = 2048
ALLOWED_HOSTS = {
    h.strip()
    for h in os.environ.get(
        "AR_IMAGE_HOSTS", "vqaxbuixddlqwwaubsif.supabase.co,envision.kiramika.com"
    ).split(",")
    if h.strip()
}


def fetch_cutout(url: str) -> bytes:
    u = urllib.parse.urlparse(url)
    if u.scheme != "https" or (u.hostname or "") not in ALLOWED_HOSTS:
        raise ValueError("Only Kiramika piece images are allowed.")
    with urllib.request.urlopen(url, timeout=30) as r:
        return r.read(15 * 1024 * 1024)


def texture_png(raw: bytes) -> bytes:
    """The picture for the card: RGBA PNG, at most MAX_SIDE on its long side."""
    im = Image.open(io.BytesIO(raw)).convert("RGBA")
    im.thumbnail((MAX_SIDE, MAX_SIDE))
    out = io.BytesIO()
    im.save(out, "PNG", optimize=True)
    return out.getvalue()


def _check(w_in: float, h_in: float) -> tuple[float, float]:
    if not (0.5 <= w_in <= 240 and 0.5 <= h_in <= 240):
        raise ValueError("That size doesn't look right.")
    return w_in * INCH, h_in * INCH


def _quad(w: float, h: float, wall: bool, flat: bool) -> tuple[list[tuple[float, float, float]], tuple[float, float, float]]:
    """Corners of the card (bottom-left, bottom-right, top-right, top-left of the picture) and its normal.
    Objects stand upright on the floor or a table, wall pieces are centred on the wall, and
    flat pieces (a platter, a tray) lie on the table with the top of the picture at the back."""
    x0, x1 = -w / 2, w / 2
    if flat:
        return [(x0, 0.0, h / 2), (x1, 0.0, h / 2), (x1, 0.0, -h / 2), (x0, 0.0, -h / 2)], (0.0, 1.0, 0.0)
    y0, y1 = (-h / 2, h / 2) if wall else (0.0, h)
    return [(x0, y0, 0.0), (x1, y0, 0.0), (x1, y1, 0.0), (x0, y1, 0.0)], (0.0, 0.0, 1.0)


def build_glb(png: bytes, w_in: float, h_in: float, wall: bool = False, flat: bool = False) -> bytes:
    w, h = _check(w_in, h_in)
    pts, n = _quad(w, h, wall, flat)
    pos = struct.pack("<12f", *[c for p in pts for c in p])
    nrm = struct.pack("<12f", *(list(n) * 4))
    lo = [min(p[i] for p in pts) for i in range(3)]
    hi = [max(p[i] for p in pts) for i in range(3)]
    uv = struct.pack("<8f", 0, 1, 1, 1, 1, 0, 0, 0)  # glTF: v = 0 is the top of the image
    idx = struct.pack("<6H", 0, 1, 2, 0, 2, 3)

    parts: list[bytes] = []
    views = []

    def add(data: bytes, target: int | None = None) -> int:
        off = sum(len(p) for p in parts)
        parts.append(data + b"\0" * (-len(data) % 4))
        v = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if target:
            v["target"] = target
        views.append(v)
        return len(views) - 1

    vp, vn, vt, vi = add(pos, 34962), add(nrm, 34962), add(uv, 34962), add(idx, 34963)
    vimg = add(png)
    gltf = {
        "asset": {"version": "2.0", "generator": "Kiramika Envision"},
        "extensionsUsed": ["KHR_materials_unlit"],
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "Piece"}],
        "meshes": [{"primitives": [{
            "attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2},
            "indices": 3,
            "material": 0,
        }]}],
        "materials": [{
            "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0, "roughnessFactor": 1},
            "alphaMode": "MASK",
            "alphaCutoff": 0.5,
            "doubleSided": True,
            "extensions": {"KHR_materials_unlit": {}},
        }],
        "textures": [{"source": 0, "sampler": 0}],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}],
        "images": [{"bufferView": vimg, "mimeType": "image/png"}],
        "accessors": [
            {"bufferView": vp, "componentType": 5126, "count": 4, "type": "VEC3",
             "min": lo, "max": hi},
            {"bufferView": vn, "componentType": 5126, "count": 4, "type": "VEC3"},
            {"bufferView": vt, "componentType": 5126, "count": 4, "type": "VEC2"},
            {"bufferView": vi, "componentType": 5123, "count": 6, "type": "SCALAR"},
        ],
        "bufferViews": views,
        "buffers": [{"byteLength": sum(len(p) for p in parts)}],
    }
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    binary = b"".join(parts)
    total = 12 + 8 + len(js) + 8 + len(binary)
    return (
        struct.pack("<4sII", b"glTF", 2, total)
        + struct.pack("<I4s", len(js), b"JSON") + js
        + struct.pack("<I4s", len(binary), b"BIN\0") + binary
    )


def _usda(w: float, h: float, wall: bool, flat: bool = False) -> str:
    # AR Quick Look's wall anchor works like ARKit's: its Y axis points out of the wall and -Z
    # points up the wall. Drawn upright, a wall card would stick straight out of the wall like a
    # shelf, so it is laid in the anchor's X-Z plane instead (top of the picture toward -Z).
    pts, n = _quad(w, h, wall, flat or wall)
    f = lambda v: f"{v:.5f}"  # noqa: E731
    v3 = lambda p: f"({f(p[0])}, {f(p[1])}, {f(p[2])})"  # noqa: E731
    points = ", ".join(v3(p) for p in pts)
    normals = ", ".join([v3(n)] * 4)
    align = "vertical" if wall else "horizontal"
    return f"""#usda 1.0
(
    defaultPrim = "Piece"
    metersPerUnit = 1
    upAxis = "Y"
)

def Xform "Piece" (
    prepend apiSchemas = ["Preliminary_AnchoringAPI"]
    assetInfo = {{
        string name = "Piece"
    }}
    kind = "component"
)
{{
    uniform token preliminary:anchoring:type = "plane"
    uniform token preliminary:planeAnchoring:alignment = "{align}"

    def Mesh "Card"
    {{
        uniform bool doubleSided = 1
        int[] faceVertexCounts = [4]
        int[] faceVertexIndices = [0, 1, 2, 3]
        rel material:binding = </Piece/Look>
        normal3f[] normals = [{normals}] (
            interpolation = "vertex"
        )
        point3f[] points = [{points}]
        texCoord2f[] primvars:st = [(0, 0), (1, 0), (1, 1), (0, 1)] (
            interpolation = "vertex"
        )
        uniform token subdivisionScheme = "none"
    }}

    def Material "Look"
    {{
        token outputs:surface.connect = </Piece/Look/Surface.outputs:surface>

        def Shader "Surface"
        {{
            uniform token info:id = "UsdPreviewSurface"
            color3f inputs:diffuseColor.connect = </Piece/Look/Picture.outputs:rgb>
            float inputs:metallic = 0
            float inputs:opacity.connect = </Piece/Look/Picture.outputs:a>
            float inputs:opacityThreshold = 0.5
            float inputs:roughness = 1
            token outputs:surface
        }}

        def Shader "Coords"
        {{
            uniform token info:id = "UsdPrimvarReader_float2"
            string inputs:varname = "st"
            float2 outputs:result
        }}

        def Shader "Picture"
        {{
            uniform token info:id = "UsdUVTexture"
            asset inputs:file = @texture.png@
            float2 inputs:st.connect = </Piece/Look/Coords.outputs:result>
            token inputs:wrapS = "clamp"
            token inputs:wrapT = "clamp"
            float outputs:a
            float3 outputs:rgb
        }}
    }}
}}
"""


def _add_aligned(z: zipfile.ZipFile, buf: io.BytesIO, name: str, data: bytes) -> None:
    """USDZ needs every file's data to start on a 64-byte boundary, uncompressed."""
    start = buf.tell()
    base = start + 30 + len(name.encode()) + 4
    pad = -base % 64
    info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
    info.compress_type = zipfile.ZIP_STORED
    info.extra = struct.pack("<HH", 0x1986, pad) + b"\0" * pad
    z.writestr(info, data)


def build_usdz(png: bytes, w_in: float, h_in: float, wall: bool = False, flat: bool = False) -> bytes:
    w, h = _check(w_in, h_in)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as z:
        _add_aligned(z, buf, "piece.usda", _usda(w, h, wall, flat).encode())
        _add_aligned(z, buf, "texture.png", png)
    return buf.getvalue()
