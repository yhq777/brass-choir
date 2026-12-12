"""Render at 48 fps and stream the output directly to an H.264 encoder."""

from pathlib import Path
import os, sys, subprocess, time
import numpy as np
from PIL import Image
from render import setup, draw, ROOT, camera
from score import make, SECONDS

W, H, FPS = 1920, 1080, 48


def stills(lib):
    for filename, at, cam in [
        ("poster", 0, camera(0)),
        ("cover", 5, ((-0.04, 0.13, 0.62), 1.332, 0.636, 10.06, 0.29, 13)),
        ("angle", 9, ((0, 0, 0.58), -2.2, 0.61, 13.82, 0.304, 12)),
    ]:
        frame = draw(lib, W, H, at, cam)
        path = ROOT / ("build" if filename == "angle" else "media") / (filename + ".jpg")
        photo = Image.fromarray(frame).convert("RGB")
        photo.resize((1440, 810), Image.Resampling.LANCZOS).save(path, quality=87, optimize=True)
        photo.resize((800, 450), Image.Resampling.LANCZOS).save(
            "build/" + filename + "-small.jpg", quality=92
        )


def movie(lib):
    import imageio_ffmpeg

    make()
    target = ROOT / "build" / "movie.mp4"
    cmd = [
        imageio_ffmpeg.get_ffmpeg_exe(),
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgba",
        "-s",
        f"{W}x{H}",
        "-framerate",
        str(FPS),
        "-i",
        "pipe:0",
        "-i",
        "build/choir.wav",
        "-c:v",
        "libx264",
        "-threads",
        "2",
        "-crf",
        "18",
        "-maxrate",
        "8500k",
        "-bufsize",
        "13000k",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-g",
        str(FPS * 2),
        "-vf",
        "scale=out_color_matrix=bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        "-colorspace",
        "bt709",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-af",
        "volume=0.72",
        "-movflags",
        "+faststart",
        "-metadata",
        "title=Brass Choir",
        "-metadata",
        "artist=yhq777",
        str(target),
    ]
    start = time.perf_counter()
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as enc:
        for i in range(FPS * SECONDS):
            t = i / FPS
            # Two shutter samples, one quarter-frame apart. Never blend across edits.
            a = draw(lib, W, H, t)
            b = draw(lib, W, H, t + 0.25 / FPS)
            frame = np.add(a >> 1, b >> 1, dtype=np.uint8)
            enc.stdin.write(memoryview(frame).cast("B"))
            if i % 96 == 0:
                print("frame", i, round(time.perf_counter() - start, 1), "s", flush=True)
        enc.stdin.close()
        if enc.wait():
            raise RuntimeError("Encoder exited early")
    if b"moov" not in target.read_bytes()[:4096]:
        raise ValueError("MP4 has no fast-start index")
    target.replace(ROOT / "media/brass-choir.mp4")
    print(
        "Completed",
        FPS * SECONDS,
        "frames in",
        round(time.perf_counter() - start, 1),
        "s",
        flush=True,
    )


if __name__ == "__main__":
    lib = setup(W, H, 2)
    stills(lib)
    if "--stills" not in sys.argv:
        movie(lib)
