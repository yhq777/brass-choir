# Brass Choir · 星轨八音盒

[Play the instrument](https://yhq777.github.io/brass-choir/?lang=en#instrument) · [中文体验](https://yhq777.github.io/brass-choir/?lang=zh) · [16-second film](https://yhq777.github.io/brass-choir/media/brass-choir.mp4) · [Animated model](media/brass-choir.glb) · [MIDI](media/brass-choir.mid)

[![A brass music box with an amber sun, three orbiting jewels and sixteen lights on a blue enamel rim.](media/cover.jpg)](https://yhq777.github.io/brass-choir/)

**What does a gearbox sound like?** Three jewels move past sixteen pins. Each time a jewel reaches a pin, it plays the pitch stored there. Move a single note and you'll hear it in three registers before the dial comes back around.

Try muting Coral and Lapis. Jade plays a sixteen-note phrase. Turn the other two back on to fill the gaps. Edit a pin, change the tempo, then export the result as a three-channel MIDI file. You can play and edit the score without downloading the 3D model. The browser synthesizes the sound locally. Before loading the model, a light follows each note on the [Metal render](media/atelier.jpg). The sixteen brass bars show the relative pitch of the pins. Select a pin and tap − or + to hear a semitone change while paused.

## Why 48 notes fit in a single turn

The pins are 22.5° apart. The three jewels sit 120° apart, equivalent to five and one third pin spacings. When Jade reaches a light, Lapis needs another 7.5° and Coral needs 15°. The three voices interleave evenly.

At 90 BPM each eighth note lasts a third of a second. In a 16-second circuit, each of the 48 events lands on a multiple of 16 frames at 48 fps. [The event list](media/score.json) uses zero-based pin numbers.

| Part | Teeth | Turns relative to the case |
| --- | ---: | ---: |
| Outer ring | 72 | 0 |
| Sun gear | 24 | +4 |
| Carrier | — | +1 |
| Each planet gear | 24 | −2 |

The gear generator samples involute flanks. In the carrier's frame each planet spins −3 turns. The animated GLB nests the planets under the carrier, so its +1 turn brings each planet to −2 in the viewer's frame. See [the Willis equation](https://mechanics.ju.se/MachineElements/planetary-gears.html) and [glTF animation channels](https://github.com/KhronosGroup/glTF-Tutorials/blob/main/gltfTutorial/gltfTutorial_006_SimpleAnimation.md).

The GLB contains geometry, materials and motion. The film adds Metal shading, shadows, depth of field, timed lights and the stereo score. External 3D viewers supply their own lighting. The model is a visual instrument and has no manufacturing tolerances or mechanical sound pickup.

## Run and modify

Serve the repository root with any static server. There is no frontend build step or CDN dependency.

```sh
python3 -m http.server --bind 127.0.0.1 8000
```

Open [localhost](http://127.0.0.1:8000/). WebGL 2 is needed for the orbit viewer. Drag or use the arrow keys to turn the camera. Score edits are in memory, so export your MIDI before reloading.

- [score.mjs](score.mjs) maps angles to notes and encodes standard MIDI. [app.mjs](app.mjs) schedules notes with Web Audio. [viewer.mjs](viewer.mjs) is a renderer for this particular GLB.
- [src/model.py](src/model.py) generates the mesh and animation with NumPy. [src/verify.py](src/verify.py) checks gear outlines across 121 positions in one contact period and reads the GLB back.
- [src/score.py](src/score.py) synthesizes the film score and exports the MIDI. The browser uses the same note events with a lighter synth. The film adds a mechanical click, stereo reflections and different envelopes.
- [src/frame.mm](src/frame.mm) and [src/watch.metal](src/watch.metal) draw the film. [src/render.py](src/render.py) controls the four camera moves.

Use Python 3.12 with NumPy and Shapely for the model checks. Node.js 24 runs the browser score tests. The film also requires macOS, Metal, Xcode Command Line Tools, Pillow and imageio-ffmpeg. The encoder receives frames through a pipe. Rebuilding replaces the corresponding generated files in `media/`.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install numpy shapely pillow imageio-ffmpeg
python src/model.py
python src/verify.py
python src/score.py
node --test score.test.mjs
python src/film.py
```

## 中文

三颗宝石每隔 120° 排列，16 个音位均匀分布在外圈。每转 7.5°，恰好有一颗宝石经过一个音位。试着只开翡翠声部，再把珊瑚和青金加回来，听听 16 个音怎样交织成 48 个音。网页可以改音高、调速度、导出 MIDI。短片和模型均由代码生成。

Created with OpenAI Codex. Code, original model, film and music are available under the [MIT license](LICENSE).
