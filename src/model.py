"""Generate a mechanical music box, an animated GLB, and render buffers."""

from pathlib import Path
import struct, json
from math import pi, tau, sin, cos, acos, tan, radians, sqrt
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build"
BUILD.mkdir(exist_ok=True)
(ROOT / "media").mkdir(exist_ok=True)
DURATION = 16
NAMES = ["Case and fixed annulus", "Sun", "Bridge", "Lagoon", "Coral", "Moonstone"]
# Linear albedo, metallic factor and roughness.
MAT = [
    ("Burnished brass", 0.88, 0.48, 0.148, 0.94, 0.31),
    ("Gold leaf", 1.0, 0.715, 0.298, 0.92, 0.21),
    ("Midnight enamel", 0.009, 0.036, 0.051, 0.40, 0.26),
    ("Bronze", 0.32, 0.099, 0.037, 0.86, 0.37),
    ("Darkened steel", 0.044, 0.058, 0.075, 0.89, 0.33),
    ("Silver", 0.78, 0.84, 0.91, 0.96, 0.24),
    ("Ivory", 0.91, 0.77, 0.49, 0.24, 0.32),
    ("Malachite", 0.018, 0.43, 0.36, 0.47, 0.18),
    ("Carnelian", 0.8, 0.079, 0.032, 0.37, 0.17),
    ("Lapis", 0.052, 0.21, 0.72, 0.41, 0.18),
    ("Sunlight", 1.0, 0.51, 0.078, 0.31, 0.23),
    ("Starlight", 1.0, 0.78, 0.43, 0.17, 0.14),
    ("Outer lacquer", 0.016, 0.078, 0.085, 0.57, 0.30),
]
GOLD, LIGHT, INK, COPPER, IRON, SILVER, IVORY, JADE, RED, BLUE, SUN, LAMP, TEAL = range(len(MAT))
parts = {}


def polar(r, a, z):
    return np.stack(np.broadcast_arrays(r * np.cos(a), r * np.sin(a), z), axis=-1)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def rotate(v, a):
    x, y, z = np.moveaxis(v, -1, 0)
    return np.stack([x * cos(a) - y * sin(a), x * sin(a) + y * cos(a), z], axis=-1)


def surface(node, mat, xyz, normal=None):
    h, w, _ = xyz.shape
    ii = np.arange(w * h).reshape(h, w)[:-1, :-1].ravel()
    tri = (ii[:, None] + np.array([[0, 1, w + 1, 0, w + 1, w]])).reshape(-1, 3)
    v = xyz.reshape(-1, 3)
    if normal is None:
        a, b, c = v[tri].transpose(1, 0, 2)
        normal = np.zeros_like(v)
        face = np.cross(b - a, c - a)
        for k in range(3):
            np.add.at(normal, tri[:, k], face)
    q = np.concatenate([v, unit(normal.reshape(-1, 3))], axis=-1).astype("<f4")
    parts.setdefault((node, mat), []).append((q, tri))


def lathe(node, mat, rz, n=96, center=(0, 0), arc=(0, tau), smooth=False):
    a = np.linspace(*arc, n + 1)
    p = np.asarray(rz, dtype=float)
    if not smooth:
        p = np.repeat(p, 2, axis=0)[1:-1]
    dr, dz = np.gradient(p, axis=0).T
    if not smooth:
        dr, dz = np.repeat(np.diff(p, axis=0)[::2], 2, axis=0).T
    r, z = p.T
    xyz = polar(r[:, None], a, z[:, None]) + [*center, 0]
    norm = polar(dz[:, None], a, -dr[:, None])
    surface(node, mat, xyz, norm)


def bezel(node, mat, r, R, z, Z, b=0.012, n=96, center=(0, 0)):
    b = min(b, (R - r) * 0.45, (Z - z) * 0.45)
    lathe(
        node,
        mat,
        [
            (r + b, z),
            (R - b, z),
            (R, z + b),
            (R, Z - b),
            (R - b, Z),
            (r + b, Z),
            (r, Z - b),
            (r, z + b),
            (r + b, z),
        ],
        n,
        center,
    )


def bead(node, mat, center, r, height, n=20, steps=10):
    a = np.linspace(0, tau, n + 1)
    t = np.linspace(-pi / 2, pi / 2, steps + 1)[:, None]
    surface(
        node,
        mat,
        polar(r * np.cos(t), a, height * np.sin(t)) + center,
        polar(np.cos(t) / r, a, np.sin(t) / height),
    )


def bar(node, mat, r1, r2, w1, w2, h, H, a, offset=0, center=(0, 0), tilt=0):
    # A beveled bar with independently tapered ends.
    b = min(0.012, w1 * 0.18, w2 * 0.18, (H - h) * 0.26, (r2 - r1) * 0.20)
    frames = []
    for d, z in [(0, h), (0, H - b), (b, H)]:
        points = np.array(
            [
                [r1 + d, -w1 / 2 + d + offset, z],
                [r2 - d, -w2 / 2 + d + offset + tilt, z],
                [r2 - d, w2 / 2 - d + offset + tilt, z],
                [r1 + d, w1 / 2 - d + offset, z],
            ]
        )
        frames.append(rotate(points, a) + [*center, 0])
    v = np.array(frames)
    sides = np.array([[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]])
    faces = np.vstack([sides, sides + 4, [[8, 9, 10, 11], [0, 3, 2, 1]]])
    q = v.reshape(-1, 3)[faces]
    normal = np.cross(q[:, 1] - q[:, 0], q[:, 3] - q[:, 0])
    q = np.concatenate([q, np.repeat(unit(normal)[:, None, :], 4, axis=1)], axis=2)
    idx = (np.arange(10)[:, None] * 4 + [[0, 1, 2, 0, 2, 3]]).reshape(-1, 3)
    parts.setdefault((node, mat), []).append((q.reshape(-1, 6).astype("<f4"), idx))


def at(r, a):
    return r * cos(a), r * sin(a)


def screw(node, r, a, z, size=0.078):
    xy = at(r, a)
    bezel(node, IRON, 0.001, size * 1.27, z, z + 0.039, 0.007, 20, xy)
    bezel(node, SILVER, 0.001, size, z + 0.034, z + 0.071, 0.009, 20, xy)
    bar(
        node,
        IRON,
        -size * 0.84,
        size * 0.84,
        size * 0.26,
        size * 0.26,
        z + 0.069,
        z + 0.074,
        3.7 * a,
        center=xy,
    )


def outline(n, internal):
    # Circular tooth flanks sampled from the involute of the base circle.
    d = -1 if internal else 1
    pitch = 0.05 * n
    pressure = radians(20)
    base = pitch * cos(pressure)
    tip = pitch + d * 0.098
    root = pitch - d * 0.122

    def half(r):
        t = acos(min(1, base / r))
        return pi / (2 * n) - 0.003 / pitch + d * ((tan(pressure) - pressure) - (tan(t) - t))

    rs = np.linspace(max(root, base), tip, 6)
    if root < base:
        rs = np.r_[root, rs]
    flank = [(-half(r), r) for r in rs]
    profile = [(-pi / n, root)] + flank + [(0, tip)] + [(-a, r) for a, r in reversed(flank)]
    q = np.array(
        [(a + i * tau / n, r) for i in range(n) for a, r in profile] + [(tau - pi / n, root)]
    )
    return q.T


def gear(node, internal=False):
    n = 72 if internal else 24
    a, r = outline(n, internal)
    other = 3.846 if internal else 0.896
    # Work in outward-to-inward order at the top.
    z, Z = 0.31, 0.555
    d = -1 if internal else 1
    pts = polar(r, a, 0.0)
    v = np.roll(pts[:-1], -1, axis=0) - pts[:-1]
    normals = unit(np.stack([v[:, 1], -v[:, 0], np.zeros(len(v))], axis=1))
    bisectors = unit(normals + np.roll(normals, 1, axis=0))
    inset = pts - d * 0.010 * np.vstack([bisectors, bisectors[0]])
    edges = [
        polar(other, a, z),
        inset + [0, 0, z],
        pts + [0, 0, z + 0.013],
        pts + [0, 0, Z - 0.013],
        inset + [0, 0, Z],
        polar(other, a, Z),
        polar(other, a, z),
    ]
    for i, (u, v) in enumerate(zip(edges, edges[1:])):
        mat = [COPPER, GOLD, GOLD, LIGHT, GOLD, COPPER][i]
        # Duplicate flank vertices at hard edges.
        f = np.stack([u, v])
        if internal:
            f = f[:, ::-1]
        if i in (1, 2, 3):
            f = np.repeat(f, 2, axis=1)[:, 1:-1]
        surface(node, mat, f)


def build():
    bezel(0, IRON, 0.001, 4.96, -0.72, -0.57, 0.055, 192)
    bezel(0, COPPER, 0.001, 5.08, -0.59, -0.44, 0.045, 192)
    bezel(0, TEAL, 0.001, 5.014, -0.46, 0.12, 0.035, 192)
    bezel(0, GOLD, 4.94, 5.043, -0.33, -0.28, 0.015, 192)
    bezel(0, INK, 0.001, 4.97, 0.085, 0.165, 0.018, 192)
    for i in range(120):
        a = tau * i / 120
        bar(0, GOLD if i % 5 == 0 else COPPER, 3.0, 3.34, 0.009, 0.022, 0.166, 0.174, a)
    for r in (1.06, 1.685, 2.42, 2.98, 3.37, 3.41):
        bezel(0, GOLD, r, r + 0.012, 0.165, 0.177, 0.004, 160)
    # A restrained engraved star field underneath the bridge.
    rng = np.random.default_rng(316)
    for i in range(152):
        a = rng.uniform(0, tau)
        r = rng.uniform(1.18, 3.34)
        s = rng.uniform(0.008, 0.026)
        bead(0, LIGHT, (*at(r, a), 0.175), s, 0.008, 6, 3)
    gear(0, True)
    bezel(0, COPPER, 3.791, 4.994, 0.15, 0.518, 0.016, 192)
    bezel(0, INK, 3.841, 4.824, 0.499, 0.556, 0.009, 192)
    for r, R, z, Z in [
        (3.774, 3.839, 0.519, 0.59),
        (3.891, 3.91, 0.554, 0.569),
        (4.075, 4.09, 0.555, 0.577),
        (4.635, 4.648, 0.554, 0.57),
        (4.77, 4.83, 0.536, 0.607),
        (4.844, 4.96, 0.495, 0.63),
        (4.966, 5.025, 0.315, 0.404),
    ]:
        bezel(0, LIGHT if R - r < 0.06 else GOLD, r, R, z, Z, 0.015, 192)
    for i in range(192):
        a = tau * i / 192
        if i % 12 == 0:
            continue
        big = i % 3 == 0
        bar(
            0,
            LIGHT if big else GOLD,
            4.65 if big else 4.70,
            4.753,
            0.018 if big else 0.009,
            0.032 if big else 0.013,
            0.555,
            0.57,
            a,
        )
    for i in range(16):
        a = tau * i / 16
        center = at(4.35, a)
        bezel(0, GOLD, 0.001, 0.15, 0.554, 0.638, 0.018, 24, center)
        bezel(0, IRON, 0.001, 0.111, 0.631, 0.656, 0.005, 24, center)
        bead(0, LAMP, (*center, 0.655), 0.085, 0.057)
        for r, R in [(4.106, 4.179), (4.53, 4.734)]:
            bar(0, LIGHT, r, R, 0.006, 0.043, 0.555, 0.58, a)
        screw(0, 4.34, a + pi / 16, 0.557, 0.057)
        for sign in [-1, 1]:
            bar(
                0, GOLD, 4.25, 4.45, 0.014, 0.014, 0.556, 0.565, a + sign * 0.064, tilt=sign * 0.278
            )
            bar(
                0,
                GOLD,
                4.25,
                4.45,
                0.014,
                0.014,
                0.556,
                0.565,
                a + sign * 0.127,
                tilt=-sign * 0.278,
            )
    for i in range(96):
        a = tau * (i + 0.5) / 96
        bead(0, LIGHT, (*at(3.991, a), 0.558), 0.024, 0.021, 8, 4)
    # Three scalloped arms carry the planet bearings under the gears.
    bezel(2, COPPER, 0.001, 0.7, 0.186, 0.291)
    for j in range(3):
        a = j * tau / 3
        bar(2, COPPER, 0.42, 2.48, 0.69, 0.53, 0.19, 0.279, a)
        bar(2, LIGHT, 0.61, 2.41, 0.45, 0.39, 0.277, 0.293, a)
        bezel(2, GOLD, 0.001, 0.40, 0.192, 0.296, 0.028, 48, at(2.4, a))
    for node in (1, 3, 4, 5):
        sun = node == 1
        gear(node)
        bezel(node, COPPER, 0.84, 0.995, 0.35, 0.568)
        bezel(node, LIGHT, 0.873, 0.918, 0.564, 0.61)
        bezel(node, TEAL if sun else INK, 0.925, 0.987, 0.566, 0.594)
        bezel(node, LIGHT, 0.997, 1.019, 0.552, 0.578)
        bezel(node, COPPER, 0.001, 0.43, 0.297, 0.65, 0.024)
        bezel(node, GOLD, 0.01, 0.408, 0.647, 0.695)
        bezel(node, IRON, 0.001, 0.348, 0.692, 0.72)
        for i in range(8):
            a = tau * i / 8
            bar(node, GOLD, 0.323, 0.876, 0.175, 0.114, 0.359, 0.554, a, tilt=0.103)
            bar(node, LIGHT, 0.372, 0.873, 0.045, 0.016, 0.553, 0.58, a, tilt=0.103)
            if i % 2 == 0:
                screw(node, 0.962, a + 0.12, 0.587, 0.038)
        for i in range(48):
            a = tau * i / 48
            bar(node, LIGHT, 1.03, 1.066, 0.024, 0.009, 0.555, 0.568, a)
        if sun:
            for i in range(24):
                a = tau * i / 24
                bar(node, LIGHT, 0.387, 0.76 if i % 2 == 0 else 0.61, 0.075, 0.004, 0.638, 0.697, a)
            bezel(node, LIGHT, 0.25, 0.44, 0.672, 0.757)
            bead(node, SUN, (0, 0, 0.815), 0.346, 0.346, 48, 28)
        else:
            bezel(node, LIGHT, 0.27, 0.33, 0.703, 0.775)
            bead(node, [JADE, RED, BLUE][node - 3], (0, 0, 0.818), 0.276, 0.291, 48, 28)
            for i in range(4):
                a = tau * i / 4 + 0.25
                bead(node, LIGHT, (*at(0.285, a), 0.808), 0.034, 0.078, 12, 8)
            # An index on one spoke makes each self-rotation readable.
            bar(node, IVORY, 0.599, 0.814, 0.124, 0.012, 0.553, 0.596, 0, offset=0.052, tilt=0.038)


def export():
    # Coordinate conversion is isolated in the glTF scene root.
    glb = bytearray()
    doc = {
        "asset": {"version": "2.0", "generator": "Brass Choir by yhq777"},
        "scene": 0,
        "scenes": [{"nodes": [6]}],
        "nodes": [],
        "materials": [],
        "accessors": [],
        "bufferViews": [],
        "meshes": [],
        "animations": [],
    }

    def view(data, stride=None, target=None):
        v = dict(buffer=0, byteOffset=len(glb), byteLength=len(data))
        if stride:
            v["byteStride"] = stride
        if target:
            v["target"] = target
        glb.extend(data)
        doc["bufferViews"].append(v)
        return len(doc["bufferViews"]) - 1

    def accessor(v, count, kind, offset=0, bounds=None, tp=5126):
        acc = {
            "bufferView": v,
            "componentType": tp,
            "count": count,
            "type": kind,
            "byteOffset": offset,
        }
        if bounds is not None:
            acc.update(min=bounds.min(axis=0).tolist(), max=bounds.max(axis=0).tolist())
        doc["accessors"].append(acc)
        return len(doc["accessors"]) - 1

    for name, r, g, b, m, f in MAT:
        mat = {
            "name": name,
            "pbrMetallicRoughness": {
                "baseColorFactor": [r, g, b, 1],
                "metallicFactor": m,
                "roughnessFactor": f,
            },
        }
        if name in ("Sunlight", "Starlight"):
            mat["emissiveFactor"] = [0.66, 0.30, 0.052]
        doc["materials"].append(mat)

    def quat(a):
        return [0.0, 0.0, sin(a / 2), cos(a / 2)]

    vv = []
    ii = []
    start = 0
    for node, name in enumerate(NAMES):
        prim = []
        for (group, mat), items in parts.items():
            if group != node:
                continue
            pos = []
            faces = []
            j = 0
            for v, i in items:
                pos.append(v)
                faces.append(i + j)
                j += len(v)
            v = np.concatenate(pos)
            i = np.concatenate(faces)
            a, b, c = v[i, :3].transpose(1, 0, 2)
            i = i[np.linalg.norm(np.cross(b - a, c - a), axis=-1) > 1e-10]
            use, remap = np.unique(i.ravel(), return_inverse=True)
            v = v[use]
            i = remap.astype("<u4").reshape(-1, 3)
            assert np.all(np.isfinite(v)) and np.allclose(
                np.linalg.norm(v[:, 3:], axis=1), 1, atol=0.0001
            )
            bv = view(v.tobytes(), 24, 34962)
            attr = {
                "POSITION": accessor(bv, len(v), "VEC3", bounds=v[:, :3]),
                "NORMAL": accessor(bv, len(v), "VEC3", 12),
            }
            ix = accessor(view(i.tobytes(), target=34963), i.size, "SCALAR", tp=5125)
            prim.append({"attributes": attr, "material": mat, "indices": ix})
            vv.append(np.column_stack([v, np.full((len(v), 2), [node, mat])]).astype("<f4"))
            ii.append(i + start)
            start += len(v)
        doc["meshes"].append({"name": name, "primitives": prim})
        entry = {"name": name, "mesh": node}
        if node == 2:
            entry["children"] = [3, 4, 5]
        if node >= 3:
            entry.update(translation=[*at(2.4, tau * (node - 3) / 3), 0], rotation=quat(pi / 24))
        doc["nodes"].append(entry)
    doc["nodes"].append(
        dict(name="Brass Choir", rotation=[-sqrt(0.5), 0, 0, sqrt(0.5)], children=[0, 1, 2])
    )
    times = np.linspace(0, DURATION, 65, dtype="<f4")[:, None]
    input_id = accessor(view(times.tobytes()), len(times), "SCALAR", bounds=times)
    motion = dict(name="One revolution", channels=[], samplers=[])
    for node, speed, base in [
        (1, 4, 0),
        (2, 1, 0),
        (3, -3, pi / 24),
        (4, -3, pi / 24),
        (5, -3, pi / 24),
    ]:
        arr = np.array(
            [quat(base + tau * speed * float(t) / DURATION) for t in times.flat], dtype="<f4"
        )
        frame = accessor(view(arr.tobytes()), len(arr), "VEC4")
        motion["channels"].append(
            dict(sampler=len(motion["samplers"]), target=dict(node=node, path="rotation"))
        )
        motion["samplers"].append(dict(input=input_id, output=frame, interpolation="LINEAR"))
    doc["animations"].append(motion)
    doc["buffers"] = [dict(byteLength=len(glb))]
    info = json.dumps(doc, separators=(",", ":"), ensure_ascii=True).encode()
    info += b" " * (-len(info) % 4)
    path = ROOT / "media" / "brass-choir.glb"
    path.write_bytes(
        struct.pack("<4sIIII", b"glTF", 2, 28 + len(info) + len(glb), len(info), 0x4E4F534A)
        + info
        + struct.pack("<I4s", len(glb), b"BIN\0")
        + glb
    )
    vertices = np.concatenate(vv)
    triangles = np.concatenate(ii).astype("<u4")
    print(
        f"{len(vertices):,} vertices, {len(triangles):,} triangles, {path.stat().st_size:,} bytes"
    )
    (BUILD / "mesh.bin").write_bytes(
        struct.pack("<II", len(vertices), triangles.size) + vertices.tobytes() + triangles.tobytes()
    )


if __name__ == "__main__":
    build()
    export()
