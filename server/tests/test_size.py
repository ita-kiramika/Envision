"""Size guess: metres to pixels per inch, without loading the model."""
import numpy as np

from app import size


def test_grid_keeps_shape_and_uses_medians():
    z = np.ones((60, 80), np.float32) * 3
    z[:30] = 2
    g = size.grid(z, 80 / 60, out_w=8)
    assert g.shape == (6, 8)
    assert np.allclose(g[0], 2) and np.allclose(g[-1], 3)


def test_ppi_share_follows_distance():
    # 2 m away, 1000 px wide photo, focal 0.811 of the width: about 10 px per inch
    p = size.ppi_share(np.array([[2.0, 4.0]], np.float32), 1000, 750)
    assert abs(p[0, 0] * 1000 - 811 / (2 * 39.3701)) < 0.01
    assert abs(p[0, 0] / p[0, 1] - 2) < 1e-6
