// One circuit has 48 events. The three planets start 16 ticks apart.
// An outer pin is spaced every three ticks, so exactly one voice reaches it.
export const original = [62, 69, 67, 65, 69, 72, 65, 64, 62, 69, 65, 60, 67, 64, 60, 57];
export function note(tick, pins) {
  tick = ((tick % 48) + 48) % 48;
  const planet = (48 - tick) % 3;
  const pin = ((tick + 16 * planet) % 48) / 3;
  return { tick, planet, pin, midi: pins[pin] + [-12, 12, 0][planet] };
}
export function pitchName(midi) {
  return (
    ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"][midi % 12] +
    (Math.floor(midi / 12) - 1)
  );
}
function variable(value) {
  const out = [value & 127];
  while (value > 127) {
    value >>= 7;
    out.unshift(128 | (value & 127));
  }
  return out;
}
function word(n) {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
}
export function midiBytes(pins, bpm, enabled) {
  const tempo = Math.round(60000000 / bpm);
  const track = [0, 255, 81, 3, ...word(tempo).slice(1), 0, 192, 11, 0, 193, 10, 0, 194, 8];
  let last = 0;
  for (let k = 0; k < 48; k++) {
    const { planet: p, midi } = note(k, pins);
    if (!enabled[p]) continue;
    track.push(
      ...variable(k * 240 - last),
      144 + p,
      midi,
      [82, 61, 77][p],
      ...variable(225),
      128 + p,
      midi,
      0,
    );
    last = k * 240 + 225;
  }
  track.push(...variable(48 * 240 - last), 255, 47, 0);
  return new Uint8Array([
    77,
    84,
    104,
    100,
    0,
    0,
    0,
    6,
    0,
    0,
    0,
    1,
    1,
    224,
    77,
    84,
    114,
    107,
    ...word(track.length),
    ...track,
  ]);
}
