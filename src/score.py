"""Three independent timbres. The order and timing are fixed by the gear train."""

import wave, struct, math, json
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
RATE = 48000
SECONDS = 16
COUNT = 48
# Reading clockwise from +X in the printed score reverses this array.
PINS = [62, 69, 67, 65, 69, 72, 65, 64, 62, 69, 65, 60, 67, 64, 60, 57]


def events():
    for j in range(COUNT):
        planet = (-j) % 3
        index = ((j + planet * 16) // 3) % 16
        assert ((j + 16 * planet) % 48) == (index * 3) % 48
        yield dict(tick=j, planet=planet, pin=index, midi=PINS[index] + [-12, 12, 0][planet])


def varlen(x):
    q = [x & 127]
    while x > 127:
        x = x >> 7
        q.append(128 | (x & 127))
    return bytes(q[::-1])


def midi(notes, path):
    # 90 beats per minute. One pin event every eighth note.
    stream = [(0, b"\xff\x51\x03" + (666667).to_bytes(3, "big"))]
    for k, patch in enumerate([11, 10, 8]):
        stream.append((0, bytes([192 + k, patch])))
    for n in notes:
        pos = n["tick"] * 240
        c = n["planet"]
        stream.extend(
            [
                (pos, bytes([144 + c, n["midi"], [82, 61, 77][c]])),
                (pos + 225, bytes([128 + c, n["midi"], 0])),
            ]
        )
    last = 0
    track = bytearray()
    for t, payload in sorted(stream, key=lambda e: e[0]):
        track.extend(varlen(t - last) + payload)
        last = t
    track.extend(varlen(240 * COUNT - last) + b"\xff\x2f\x00")
    path.write_bytes(
        b"MThd"
        + struct.pack(">IHHH", 6, 0, 1, 480)
        + b"MTrk"
        + struct.pack(">I", len(track))
        + track
    )


def synth(notes):
    size = RATE * SECONDS
    mix = np.zeros((size, 2))
    rng = np.random.default_rng(622)
    nframes = RATE * 4
    t = np.arange(nframes) / RATE
    for n in notes:
        k = n["planet"]
        f = 440 * 2 ** ((n["midi"] - 69) / 12)
        start = n["tick"] * (RATE // 3)
        tail = np.minimum(1, (4.0 - t) * 8)
        tone = np.zeros(nframes)
        # Felted bass, steel tine and a soft celesta. Decay times differ by partial.
        partials = [
            [(1, 1, 1.14), (2.002, 0.27, 0.57), (3.01, 0.105, 0.35), (5.42, 0.04, 0.094)],
            [(1, 1, 0.70), (1.003, 0.21, 0.56), (2.76, 0.26, 0.21), (5.41, 0.12, 0.11)],
            [(1, 1, 0.8), (2.003, 0.18, 0.46), (3.98, 0.11, 0.26), (6.12, 0.046, 0.09)],
        ][k]
        for ratio, level, decay in partials:
            tone += level * np.exp(-t / decay) * np.sin(math.tau * f * ratio * t)
        tone *= 1.0 - np.exp(-t / [0.008, 0.002, 0.004][k])
        # Each mechanical click has its own short burst of high-frequency noise.
        noise = rng.normal(size=2700)
        burst = (
            np.diff(noise, prepend=0.0)
            * np.exp(-t[:2700] * 200.0)
            * (1.0 - np.exp(-t[:2700] * 1300.0))
        )
        tone[:2700] += burst * 0.049
        gain = [1.0, 0.37, 0.62][k] * (1.0 + 0.066 * math.cos(n["tick"] * math.pi / 2))
        pan = 0.53 * math.cos(math.tau * n["pin"] / 16)
        track = (tone * tail * gain)[:, None] * np.sqrt([(1.0 - pan) / 2, (1.0 + pan) / 2])
        mix[(np.arange(nframes) + start) % size] += track
    wet = mix.copy()
    for channel in (0, 1):
        for delay in [0.071, 0.113, 0.199, 0.293, 0.43, 0.533, 0.71, 0.936]:
            wet[:, channel] += (
                np.roll(mix[:, 1 - channel], round((delay + 0.016 * channel) * RATE))
                * 0.115
                * math.exp(-delay * 2.0)
            )
    wet = np.tanh(wet * 0.78)
    return np.round(wet * 26600 / np.abs(wet).max()).astype("<i2")


def make():
    (ROOT / "build").mkdir(exist_ok=True)
    (ROOT / "media").mkdir(exist_ok=True)
    notes = list(events())
    assert len({(x["pin"], x["planet"]) for x in notes}) == 48
    midi(notes, ROOT / "media" / "brass-choir.mid")
    (ROOT / "media" / "score.json").write_text(json.dumps(notes, indent=2) + "\n")
    data = synth(notes)
    with wave.open(str(ROOT / "build" / "choir.wav"), "wb") as w:
        w.setparams((2, 2, RATE, 0, "NONE", ""))
        w.writeframes(data.tobytes())
    print(
        len(data) / RATE,
        "seconds, peak",
        abs(data).max(),
        "RMS",
        np.mean((data / 32768.0) ** 2) ** 0.5,
    )


if __name__ == "__main__":
    make()
