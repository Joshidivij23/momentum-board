// Phone nav wheel geometry and motion (src/wheel.js). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEM, chord, decay, releaseTarget, snapSpin, spinFor, topIndex, wheelSize, angleDelta, pointerAngle } from '../src/wheel.js';

const N = 10; // Home … All (src/pages.js)

test('a true circle, ~80% of the width, at most 340px', () => {
  assert.equal(wheelSize(360).diameter, 288);
  assert.equal(wheelSize(430).diameter, 340);
  assert.equal(wheelSize(1000).diameter, 340);
});

test('no overlap and no clipping at every phone width from 360 to 430px', () => {
  for (let w = 360; w <= 430; w++) {
    const { diameter, radius } = wheelSize(w);
    assert.ok(chord(radius, N) >= ITEM + 4, `bubbles overlap at ${w}px`); // at least a 4px gap
    assert.ok(radius + ITEM / 2 <= diameter / 2 + 1e-9, `bubble outside the circle at ${w}px`);
    assert.ok(diameter <= w - 2 * 16, `wheel touches the screen edge at ${w}px`);
  }
});

test('the item nearest the top is picked, both ways round', () => {
  assert.equal(topIndex(N, 0), 0);
  assert.equal(topIndex(N, -36), 1);
  assert.equal(topIndex(N, -50), 1);
  assert.equal(topIndex(N, 36), 9);
  assert.equal(topIndex(N, -360 - 72), 2);
});

test('settling lands exactly on an item', () => {
  assert.equal(snapSpin(N, 17), 0);
  assert.equal(snapSpin(N, 19), 36);
  assert.equal(snapSpin(N, -100), -108);
});

test('a flick coasts further than a slow release, and both land on an item', () => {
  const still = releaseTarget(N, 10, 0);
  const flick = releaseTarget(N, 10, 1); // 1 degree per ms
  assert.equal(still, 0);
  assert.ok(flick > 200);
  assert.equal(flick % 36, 0);
});

test('the ease reaches the target and never overshoots', () => {
  let prev = 0;
  for (let t = 0; t <= 3000; t += 16) {
    const v = decay(0, 72, t);
    assert.ok(v >= prev - 1e-9 && v <= 72);
    prev = v;
  }
  assert.ok(72 - decay(0, 72, 3000) < 0.01);
});

test('opening on a page turns the shortest way to it', () => {
  assert.equal(spinFor(2, N, 0), -72);
  assert.equal(spinFor(9, N, 0), 36); // one step back, not nine forward
  assert.equal(topIndex(N, spinFor(7, N, 400)), 7);
});

test('pointer angles: 0 at the top, clockwise; deltas wrap', () => {
  assert.equal(Math.round(pointerAngle(0, -10)), 0);
  assert.equal(Math.round(pointerAngle(10, 0)), 90);
  assert.equal(angleDelta(170, -170), 20);
  assert.equal(angleDelta(-170, 170), -20);
});
