"""
Make a transparent product cutout for the room planner.

Usage:
    pip install rembg pillow scipy onnxruntime
    python scripts/make_cutout.py photo.jpg public/products/<product-id>.webp

What it does (and does not do):
- Removes the background only. The piece itself is never recoloured or retouched.
- Fills holes in the mask (light glaze areas sometimes get mistaken for background).
- Trims a thin edge so no studio-white halo is left, then crops tight to the piece.
  The planner scales by the cutout's HEIGHT, so the crop must touch the top and the
  base of the piece exactly.
"""
import sys
import numpy as np
from PIL import Image, ImageFilter
from rembg import remove, new_session
from scipy.ndimage import binary_fill_holes


def make_cutout(src: str, dst: str, target_height: int = 900, erode_px: int = 3) -> None:
    im = Image.open(src).convert("RGB")
    session = new_session("isnet-general-use")
    mask = np.array(remove(im, session=session, only_mask=True, post_process_mask=True)) > 127
    mask = binary_fill_holes(mask)
    m = Image.fromarray((mask * 255).astype("uint8"))
    m = m.filter(ImageFilter.MinFilter(erode_px * 2 + 1)).filter(ImageFilter.GaussianBlur(1.2))
    out = im.convert("RGBA")
    out.putalpha(m)
    out = out.crop(out.getbbox())
    out = out.resize((round(out.width * target_height / out.height), target_height), Image.LANCZOS)
    out.save(dst, quality=90, method=6)
    print(f"saved {dst} ({out.width}x{out.height}); check the edges before publishing")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    make_cutout(sys.argv[1], sys.argv[2])
