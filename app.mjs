import { note, original, midiBytes, pitchName } from "./score.mjs";
const el = (id) => document.getElementById(id);
const canvas = el("viewer"),
  film = el("film"),
  voices = Array.from(el("voices").children);
const text = [...document.querySelectorAll("[data-zh]")].map((item) => [item, item.textContent]);
const url = new URL(location.href);
let zh = url.searchParams.has("lang")
  ? url.searchParams.get("lang") === "zh"
  : navigator.language.startsWith("zh");
const tr = (en, cn) => (zh ? cn : en);
let pins = original.slice(),
  selected = 0,
  enabled = [true, true, true],
  bpm = 90;
let ctx = null,
  bus,
  start = 0,
  next = 0,
  held = 0,
  playing = false,
  lastTick = -1;
let viewer,
  loading = false,
  loadError = false,
  az = -1.32,
  elev = 0.838,
  zoom = 1;
const pinButtons = Array.from({ length: 16 }, (_, i) => {
  const b = document.createElement("button");
  b.innerHTML = "<small></small><span></span>";
  b.firstElementChild.textContent = String(i + 1).padStart(2, "0");
  b.onclick = () => {
    selected = i;
    showPins();
  };
  el("pins").append(b);
  return b;
});
for (let i = 48; i <= 83; i++) el("pitch").add(new Option(pitchName(i), String(i)));
function showPins() {
  pinButtons.forEach((b, i) => {
    b.lastElementChild.textContent = pitchName(pins[i]);
    b.style.setProperty("--lift", ((pins[i] - 48) / 35 * 100) + "%");
    b.setAttribute("aria-pressed", String(selected === i));
    b.setAttribute(
      "aria-label",
      tr("Pin " + (i + 1), "音位 " + (i + 1)) + " · " + pitchName(pins[i]),
    );
  });
  el("pinLabel").textContent = tr("Pin ", "音位 ") + String(selected + 1).padStart(2, "0");
  el("pitch").value = String(pins[selected]);
  enabled.forEach((on, i) => voices[i].setAttribute("aria-pressed", String(on)));
  el("bpm").value = String(bpm);
  el("speed").textContent = bpm + " BPM";
  el("play").textContent = playing ? tr("Pause", "暂停") : tr("Play", "演奏");
  el("play").classList.toggle("paused", playing);
  el("lower").disabled = pins[selected] === 48;
  el("higher").disabled = pins[selected] === 83;
  showStrike(note(Math.floor(position()), pins));
}
function loadLabel() {
  el("loadLabel").textContent = loading
    ? tr("Opening…", "正在加载…")
    : loadError
      ? tr("Retry 3D", "重新加载")
      : tr("Explore in 3D · 8.4 MB", "加载 3D 模型 · 8.4 MB");
  el("loadInfo").hidden = !viewer && !loadError;
  el("loadInfo").textContent = viewer
    ? tr("Drag or use the arrow keys to orbit.", "拖动或用方向键环绕观察。")
    : loadError
      ? tr(
          "3D unavailable. You can still play and edit the score.",
          "3D 暂时不可用，仍可演奏和编曲。",
        )
      : tr("The score works without downloading the model.", "不用加载模型也能演奏和编曲。");
}
function translate() {
  document.documentElement.lang = zh ? "zh-CN" : "en";
  for (const [item, en] of text) item.textContent = zh ? item.dataset.zh : en;
  for (const [id, en, cn] of [
    ["rewind", "Restart", "回到起点"],
    ["lower", "One semitone down", "降低半音"],
    ["higher", "One semitone up", "升高半音"],
    ["lang", "Switch to Chinese", "切换英文"]
  ]) {
    const label = tr(en, cn);
    el(id).title = label;
    el(id).setAttribute("aria-label", label);
  }
  el("still").alt=tr("A brass sun and three jeweled gears on a blue enamel dial","蓝色珐琅琴盘，黄铜太阳和三枚镶嵌宝石的齿轮");
  el("lang").textContent = tr("中文", "EN");
  el("home").href = "https://yhq777.github.io/?lang=" + tr("en", "zh");
  canvas.setAttribute(
    "aria-label",
    tr("Drag to turn the mechanical music box", "拖动旋转星轨八音盒"),
  );
  el("status").textContent = "";
  showPins();
  loadLabel();
}
el("lang").onclick = () => {
  zh = !zh;
  translate();
  const here = new URL(location.href);
  here.searchParams.set("lang", tr("en", "zh"));
  history.replaceState(null, "", here);
};
function render(t) {
  if (viewer) viewer.draw((t % 48) / 3, az, elev, zoom);
}
function resize() {
  if (!viewer) return;
  const box = el("stage").getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 1.65, 1240 / box.width);
  canvas.width = Math.round(box.width * ratio);
  canvas.height = Math.round(box.height * ratio);
  render(position());
}
let observer;
el("load").onclick = async () => {
  if (loading || viewer) return;
  loading = true;
  el("load").disabled = true;
  loadLabel();
  try {
    const { createViewer } = await import("./viewer.mjs");
    viewer = await createViewer(canvas, "media/brass-choir.glb");
    canvas.hidden = false;
    el("still").hidden = true;
    el("spark").hidden = true;
    el("lensControls").hidden = false;
    el("load").hidden = true;
    for (const id of ["zoom", "over", "resetCam"]) el(id).disabled = false;
    resize();
    observer = new ResizeObserver(resize);
    observer.observe(el("stage"));
  } catch (err) {
    console.warn(err);
    loadError = true;
    el("load").disabled = false;
  } finally {
    loading = false;
    loadLabel();
  }
};
function turn(horizontal, vertical) {
  az += horizontal;
  elev = Math.min(1.566, Math.max(0.18, elev + vertical));
  render(position());
}
let drag = null;
canvas.onpointerdown = (e) => {
  if (!e.isPrimary) return;
  canvas.setPointerCapture(e.pointerId);
  drag = [e.clientX, e.clientY];
};
canvas.onpointermove = (e) => {
  if (!drag || !canvas.hasPointerCapture(e.pointerId)) return;
  turn((drag[0] - e.clientX) * 0.009, (e.clientY - drag[1]) * 0.008);
  drag = [e.clientX, e.clientY];
};
canvas.onlostpointercapture = () => {
  drag = null;
};
canvas.onkeydown = (e) => {
  const d = {
    ArrowLeft: [-0.12, 0],
    ArrowRight: [0.12, 0],
    ArrowUp: [0, 0.095],
    ArrowDown: [0, -0.095],
  }[e.key];
  if (d) {
    e.preventDefault();
    turn(...d);
  }
};
el("zoom").oninput = (e) => {
  zoom = Number(e.target.value);
  render(position());
};
el("over").onclick = () => {
  az = -Math.PI / 2;
  elev = 1.566;
  render(position());
};
el("resetCam").onclick = () => {
  az = -1.32;
  elev = 0.838;
  zoom = 1;
  el("zoom").value = "1";
  render(position());
};
function position() {
  if (!playing) return held;
  return Math.max(0, ((ctx.currentTime - start) * bpm) / 30);
}
async function sound() {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      bus = ctx.createGain();
      bus.gain.value = 0.32;
      bus.connect(ctx.destination);
    }
    await ctx.resume();
    return true;
  } catch {
    el("status").textContent = tr(
      "Audio playback is unavailable here. MIDI export still works.",
      "此处无法播放声音，可以导出 MIDI。",
    );
    return false;
  }
}
const active = new Set();
function strike(n, time) {
  const p = n.planet;
  const freq = 440 * 2 ** ((n.midi - 69) / 12);
  const pan = ctx.createStereoPanner();
  pan.pan.value = 0.53 * Math.cos((Math.PI * n.pin) / 8);
  pan.connect(bus);
  const shape = [
    [
      [1, 1, 1.14],
      [2.002, 0.27, 0.57],
      [3.01, 0.105, 0.35],
      [5.42, 0.04, 0.094],
    ],
    [
      [1, 1, 0.7],
      [1.003, 0.21, 0.56],
      [2.76, 0.26, 0.21],
      [5.41, 0.12, 0.11],
    ],
    [
      [1, 1, 0.8],
      [2.003, 0.18, 0.46],
      [3.98, 0.11, 0.26],
      [6.12, 0.046, 0.09],
    ],
  ][p];
  let remaining = shape.length;
  for (const [ratio, level, decay] of shape) {
    const osc = ctx.createOscillator(),
      env = ctx.createGain();
    osc.frequency.value = freq * ratio;
    const amplitude = [0.56, 0.22, 0.33][p] * level;
    const peak = time + [0.009, 0.003, 0.005][p];
    env.gain.setValueAtTime(0, time);
    env.gain.linearRampToValueAtTime(amplitude, peak);
    const end = peak + Math.min(4, decay * 6);
    env.gain.exponentialRampToValueAtTime(0.00008, end);
    osc.connect(env);
    env.connect(pan);
    const handle = { p, env, osc };
    active.add(handle);
    osc.onended = () => {
      active.delete(handle);
      osc.disconnect();
      env.disconnect();
      if (--remaining === 0) pan.disconnect();
    };
    osc.start(time);
    osc.stop(end + 0.01);
  }
}
function hush(p = -1) {
  for (const h of active) {
    if (p !== -1 && p !== h.p) continue;
    const now = ctx.currentTime;
    h.env.gain.cancelScheduledValues(now);
    h.env.gain.setTargetAtTime(0, now, 0.007);
    h.osc.stop(now + 0.035);
  }
}
let timer = 0,
  raf = 0,
  lastPaint = -1;
function schedule() {
  const through = position() + (bpm / 30) * 0.11;
  while (next <= through) {
    const n = note(next, pins);
    const when = start + (next * 30) / bpm;
    if (enabled[n.planet] && when >= ctx.currentTime - 0.04)
      strike(n, Math.max(when, ctx.currentTime));
    next++;
  }
}
// Project a light onto the unmodified Metal still before the WebGL model loads.
// Camera and pin radius match the still. The cue follows the same event as the synth.
function showStrike(n) {
  const tone = ["var(--jade)", "var(--coral)", "var(--lapis)"][n.planet];
  const on = playing && enabled[n.planet];
  voices.forEach((v, i) => v.classList.toggle("active", on && i === n.planet));
  el("voiceNote").textContent = on ? pitchName(n.midi) : "—";
  el("voiceNote").style.color = on ? tone : "";
  el("counter").style.setProperty("--step", (100 * (n.tick+1) / 48) + "%");
  const spark = el("spark");
  spark.hidden = !on || Boolean(viewer);
  if (!spark.hidden) {
    const a = Math.PI * n.pin / 8 + 1.32;
    const x = 4.35 * Math.sin(a), y = 4.35 * Math.cos(a);
    const z = 1.1;
    const depth = 17.8 - y * Math.cos(.838) - z * Math.sin(.838);
    spark.style.left = (50 + 50 * x / (depth * .318 * 1.2)) + "%";
    spark.style.top = (50 + 50 * (y * Math.sin(.838) - z * Math.cos(.838)) / (depth * .318)) + "%";
    spark.style.color = tone;
  }
}
function paint(t) {
  const tick = Math.floor(t) % 48;
  if (tick !== lastTick) {
    const n = note(tick, pins);
    showStrike(n);
    for (const b of pinButtons) b.classList.remove("playing");
    if (playing && enabled[n.planet]) {
      const pin = pinButtons[n.pin];
      pin.classList.add("playing");
      pin.style.setProperty("--voice", ["var(--jade)", "var(--coral)", "var(--lapis)"][n.planet]);
    }
    el("counter").textContent = String(tick + 1).padStart(2, "0") + " / 48";
    lastTick = tick;
  }
  render(t);
}
function loop(now) {
  if (!playing) return;
  if (now - lastPaint >= 1000 / 33) {
    paint(position());
    lastPaint = now;
  }
  raf = requestAnimationFrame(loop);
}
function begin() {
  film.pause();
  playing = true;
  start = ctx.currentTime + 0.035 - (held * 30) / bpm;
  next = Math.ceil(held);
  lastTick = -1;
  showPins();
  schedule();
  timer = setInterval(schedule, 35);
  raf = requestAnimationFrame(loop);
}
function pause() {
  held = position() % 48;
  playing = false;
  clearInterval(timer);
  cancelAnimationFrame(raf);
  hush();
  lastTick = -1;
  paint(held);
  showPins();
}
film.onplay = pause;
document.addEventListener("visibilitychange", () => {
  if (document.hidden && playing) pause();
});
el("play").onclick = async () => {
  if (playing) {
    pause();
    return;
  }
  if (!enabled.some(Boolean)) {
    el("status").textContent = tr("Turn on a voice to play.", "请先打开一个声部。");
    return;
  }
  el("play").disabled = true;
  if (await sound()) {
    el("status").textContent = "";
    begin();
  }
  el("play").disabled = false;
};
el("rewind").onclick = () => {
  const was = playing;
  pause();
  held = 0;
  paint(0);
  if (was) begin();
};
el("bpm").oninput = (e) => {
  const speed = Number(e.target.value);
  const was = playing;
  if (was) pause();
  bpm = speed;
  showPins();
  if (was) begin();
};
voices.forEach(
  (v, i) =>
    (v.onclick = () => {
      enabled[i] = !enabled[i];
      if (!enabled[i]) hush(i);
      if (!enabled.some(Boolean)) pause();
      el("status").textContent = "";
      lastTick = -1;
      showPins();
    }),
);
for (const [id, step] of [["lower", -1], ["higher", 1]]) {
  el(id).onclick = () => {
    pins[selected] = Math.min(83, Math.max(48, pins[selected] + step));
    showPins();
    if (!playing) el("listen").click();
  };
}
el("pitch").onchange = (e) => {
  pins[selected] = Number(e.target.value);
  showPins();
};
el("listen").onclick = async () => {
  if (await sound()) {
    film.pause();
    const p = enabled[2] ? 2 : Math.max(0, enabled.indexOf(true));
    strike(
      { midi: pins[selected] + [-12, 12, 0][p], planet: p, pin: selected },
      ctx.currentTime + 0.02,
    );
  }
};
el("original").onclick = () => {
  pause();
  held = 0;
  selected = 0;
  enabled = [true, true, true];
  pins = original.slice();
  bpm = 90;
  showPins();
  paint(0);
  el("status").textContent = tr("Original score restored.", "已恢复原曲。");
};
el("save").onclick = () => {
  if (!enabled.some(Boolean)) {
    el("status").textContent = tr("Choose a voice before exporting.", "请先选择要导出的声部。");
    return;
  }
  const anchor = document.createElement("a");
  const obj = URL.createObjectURL(
    new Blob([midiBytes(pins, bpm, enabled)], { type: "audio/midi" }),
  );
  anchor.href = obj;
  anchor.download = "brass-choir-" + bpm + ".mid";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(obj), 5000);
  el("status").textContent = tr(
    "MIDI prepared with the current tempo and active voices.",
    "已按当前速度和开启的声部生成 MIDI。",
  );
};
translate();
