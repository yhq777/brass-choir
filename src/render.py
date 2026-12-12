"""Offline renderer. Run from the project root on macOS with Metal."""

import ctypes as ct
import os, time, subprocess, sys
from math import *
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)


def setup(w, h, scale):
    subprocess.run(
        [
            "xcrun",
            "clang++",
            "-std=c++17",
            "-O2",
            "-fobjc-arc",
            "-dynamiclib",
            "-framework",
            "Foundation",
            "-framework",
            "Metal",
            "src/frame.mm",
            "-o",
            "build/frame.dylib",
        ],
        check=True,
    )
    lib = ct.CDLL(str(ROOT / "build/frame.dylib"))
    fail = lib.setup(w, h, scale)
    if fail:
        raise RuntimeError(f"Metal init returned {fail}")
    lib.frame.argtypes = [ct.c_void_p, ct.c_void_p]
    return lib


def camera(t):
    # Focal target, azimuth, elevation, distance, half field tangent, blur.
    if t < 4:
        x = t / 4
        return (0, 0, 0.48), -1.16 + 0.56 * x, 1.04 - 0.28 * x, 18.30 - 5.5 * x, 0.318, 14
    if t < 8:
        x = (t - 4) / 4
        a = t / 16 * tau
        target = (1.91 * cos(a), 1.91 * sin(a), 0.64)
        return target, a - 0.83 + 0.60 * x, 0.73 - 0.24 * x, 7.55 - 1.5 * x, 0.296, 23
    if t < 12:
        x = (t - 8) / 4
        return (
            (0.46 - 0.8 * x, 0.12, 0.76),
            -2.78 + 1.48 * x,
            0.31 + 0.51 * x,
            6.42 + 1.41 * x,
            0.29,
            21,
        )
    x = (t - 12) / 4
    return (0, 0, 0.48), -1.67 + 0.51 * x, 1.56 - 0.52 * x, 19.65 - 1.35 * x, 0.318, 14


def draw(lib, w, h, t, cam=None):
    target, az, elev, distance, scale, blur = cam or camera(t)
    back = np.array([cos(az) * cos(elev), sin(az) * cos(elev), sin(elev)])
    right = np.array([-sin(az), cos(az), 0])
    up = np.cross(back, right)
    eye = np.asarray(target) + back * distance
    params = np.array(
        [*eye, blur, *right, scale * w / h, *up, scale, *back, distance, t, 0, w, h], np.float32
    )
    result = np.empty((h, w, 4), np.uint8)
    if lib.frame(params.ctypes.data, result.ctypes.data):
        raise RuntimeError("Metal render failed")
    return result


def preview():
    w, h = 960, 540
    lib = setup(w, h, 2)
    for t in (0, 3.9, 5, 7.75, 8.1, 10.8, 12.0, 15.0):
        start = time.perf_counter()
        frame = draw(lib, w, h, t)
        Image.fromarray(frame).convert("RGB").save(f"build/view-{t}.jpg", quality=94)
        print(t, round(time.perf_counter() - start, 3), flush=True)


if __name__ == "__main__":
    preview()
