import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { note, original, midiBytes } from "./score.mjs";

test("all three jewels play all sixteen pins, in phase with the rendered score", () => {
  const notes = Array.from({ length: 48 }, (_, j) => note(j, original));
  assert.deepEqual(
    notes,
    JSON.parse(fs.readFileSync(new URL("./media/score.json", import.meta.url))),
  );
  for (const n of notes) {
    const angle = n.tick * 7.5 + n.planet * 120;
    assert.equal(angle % 360, n.pin * 22.5);
  }
  for (let p = 0; p < 3; p++)
    assert.equal(new Set(notes.filter((n) => n.planet === p).map((n) => n.pin)).size, 16);
});
test("a pin edit changes exactly three events, in different octaves", () => {
  const pins = original.slice();
  pins[7]++;
  const changed = [];
  for (let k = 0; k < 48; k++)
    if (note(k, pins).midi !== note(k, original).midi) changed.push(note(k, pins).midi);
  assert.deepEqual(
    changed.sort((a, b) => a - b),
    [53, 65, 77],
  );
  assert.deepEqual(note(48, pins), note(0, pins));
});
test("browser MIDI matches the film score byte for byte", () => {
  const bytes = midiBytes(original, 90, [true, true, true]);
  assert.deepEqual(
    Buffer.from(bytes),
    fs.readFileSync(new URL("./media/brass-choir.mid", import.meta.url)),
  );
});
test("one active voice exports sixteen notes at the selected tempo", () => {
  const bytes = midiBytes(original, 120, [false, false, true]);
  assert.deepEqual([...bytes.slice(26, 29)], [7, 161, 32]);
  let i = 38,
    count = 0,
    ticks = 0;
  while (i < bytes.length) {
    let dt = 0;
    do {
      dt = 128 * dt + (bytes[i] & 127);
    } while (bytes[i++] & 128);
    ticks += dt;
    if (bytes[i] === 255) break;
    if (bytes[i] === 146) count++;
    else assert.equal(bytes[i], 130);
    i += 3;
  }
  assert.equal(count, 16);
  assert.equal(ticks, 48 * 240);
  assert.deepEqual([...bytes.slice(i)], [255, 47, 0]);
});
