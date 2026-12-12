"""Geometric checks over a complete mesh period, plus GLB structural checks."""

import struct, json
import numpy as np
from math import pi, tau, cos, sin
from shapely.geometry import Polygon
from shapely.affinity import translate, rotate
from model import outline, polar, ROOT


def contour(n, inv):
    a, r = outline(n, inv)
    p = Polygon(polar(r, a, 0)[:-1, :2])
    assert p.is_valid
    return p


def gear_test():
    spur = contour(24, False)
    ring = contour(72, True)
    gaps = []
    # In a frame locked to the carrier the gears rotate +/-3, the ring -1.
    # Every five degrees of carrier motion repeats every contact.
    for k in range(121):
        t = k * 5 / 120
        p = translate(rotate(spur, 7.5 - 3 * t, origin=(0, 0)), 2.4)
        s = rotate(spur, 3 * t, origin=(0, 0))
        r = rotate(ring, -t, origin=(0, 0))
        assert s.disjoint(p) and r.contains(p), (k, s.intersection(p).area, p.difference(r).area)
        gaps.append([s.distance(p), r.boundary.distance(p)])
    assert 2 * 1.298 < 2 * 2.4 * sin(pi / 3)
    assert 24 % 3 == 0 and (72 + 24) % 3 == 0
    print("121 poses, minimum nominal flank clearance", np.min(gaps, axis=0))


def gltf_test():
    data = (ROOT / "media/brass-choir.glb").read_bytes()
    magic, ver, size, j, tag = struct.unpack("<4sIIII", data[:20])
    assert magic == b"glTF" and ver == 2 and size == len(data) and tag == 0x4E4F534A
    doc = json.loads(data[20 : 20 + j])
    buf = data[28 + j :]
    assert doc["buffers"][0]["byteLength"] == len(buf)

    def get(index):
        a = doc["accessors"][index]
        v = doc["bufferViews"][a["bufferView"]]
        n = {"VEC3": 3, "VEC4": 4, "SCALAR": 1}[a["type"]]
        step = v.get("byteStride", n * 4)
        offset = v["byteOffset"] + a["byteOffset"]
        dtype = "<f4" if a["componentType"] == 5126 else "<u4"
        assert a["byteOffset"] + step * (a["count"] - 1) + n * 4 <= v["byteLength"]
        return np.ndarray((a["count"], n), dtype, buf, offset, (step, 4))

    for mesh in doc["meshes"]:
        for prim in mesh["primitives"]:
            norms = get(prim["attributes"]["NORMAL"])
            assert np.allclose(np.linalg.norm(norms, axis=1), 1, atol=1e-5)
            assert (
                get(prim["indices"]).max() < len(norms) == len(get(prim["attributes"]["POSITION"]))
            )
    clip = doc["animations"][0]
    for ch, speed in zip(clip["channels"], [4, 1, -3, -3, -3], strict=True):
        s = clip["samplers"][ch["sampler"]]
        dates, q = get(s["input"]), get(s["output"])
        assert len(dates) == len(q) and dates[0] == 0 and dates[-1] == 16
        assert np.allclose(np.linalg.norm(q, axis=1), 1.0)
        angle = 2 * np.unwrap(np.arctan2(q[:, 2], q[:, 3]).astype("float64"))
        assert np.allclose(angle - angle[0], speed * tau * dates[:, 0] / 16, atol=1e-5)
    assert doc["nodes"][2]["children"] == [3, 4, 5]
    print("GLB verified, animated sun, carrier and three planets")


if __name__ == "__main__":
    gear_test()
    gltf_test()
