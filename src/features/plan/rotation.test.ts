import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { advanceRotation, beginRotation } from './rotation.ts';

const center = { x: 100, y: 60 };
const pointerAt = (degrees: number) => {
  const radians = degrees * Math.PI / 180;
  return { x: center.x + 30 * Math.cos(radians), y: center.y + 30 * Math.sin(radians) };
};

test('rotation follows the pointer across the angular seam in either direction', () => {
  for (const direction of [-1, 1]) {
    const drag = beginRotation(center, pointerAt(direction * 170), 20);
    const next = advanceRotation(drag, pointerAt(direction * -170), 4);
    assert.ok(Math.abs(next.rotationDeg - (20 + direction * 20)) < 1e-10);
  }
});

test('rotation tracks a full turn and holds its angle when the pointer reaches the pivot', () => {
  let drag = beginRotation(center, pointerAt(15), 20);
  for (const heading of [105, 195, 285, 375]) {
    drag = advanceRotation(drag, pointerAt(heading), 4);
  }
  assert.ok(Math.abs(drag.rotationDeg - 380) < 1e-10);
  assert.equal(advanceRotation(drag, center, 4), drag);
});
