// Phone nav wheel geometry and motion (src/wheel.js). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { DIAL, ITEM, chord, fanStyle, segmentPath, decay, releaseTarget, snapSpin, spinFor, topIndex, wheelSize, angleDelta, pointerAngle } from '../src/wheel.js';

const N = 10; // Home … All (src/pages.js)

test('the dial is 66% of the width, at most 288px', () => {
  assert.equal(Math.round(wheelSize(400).diameter), 264);
  assert.equal(wheelSize(1000).diameter, 288);
});

test('icons and labels never overlap or leave the screen, at every phone width from 360 to 430px', () => {
  for (let w = 360; w <= 430; w++) {
    const { diameter, radius, fanRadius } = wheelSize(w);
    assert.ok(chord(radius, N) >= ITEM, `icons overlap at ${w}px`);
    // Every label as wide as the widest, "Interviewing": about 94px in 16px semibold, plus padding.
    const pills = [0, 1, 2].map((i) => {
      const f = fanStyle(i, N, 0);
      const a = (f.angle * Math.PI) / 180;
      return { x: fanRadius * Math.sin(a), y: fanRadius * Math.cos(a), hw: 57 * f.scale, hh: 18 * f.scale };
    });
    for (const p of pills) assert.ok(p.x + p.hw <= w / 2 - 8, `label off screen at ${w}px`);
    for (const p of pills.slice(1))
      assert.ok(Math.hypot(p.x - p.hw, p.y - p.hh) > (diameter * DIAL.outer) / DIAL.size, `label on the ring at ${w}px`);
    for (const [p, q] of [[pills[0], pills[1]], [pills[1], pills[2]]])
      assert.ok(p.y - q.y >= p.hh + q.hh || q.x - p.x >= p.hw + q.hw, `labels overlap at ${w}px`);
  }
});

test('labels arc over the dial: the selected one is on top and sharp, neighbours shrink and fade both ways', () => {
  assert.deepEqual(fanStyle(2, N, -72), { angle: 0, scale: 1, opacity: 1, visible: true });
  const right = fanStyle(3, N, -72);
  const left = fanStyle(1, N, -72);
  assert.ok(right.angle > 0 && right.scale < 1 && right.opacity < 1);
  assert.deepEqual([left.angle, left.scale, left.opacity], [-right.angle, right.scale, right.opacity]);
  const shown = [...Array(N).keys()].filter((i) => fanStyle(i, N, -72 - 360).visible);
  assert.deepEqual(shown, [0, 1, 2, 3, 4]);
});

test('a ring segment is a closed outline', () => {
  assert.match(segmentPath(N), /^M[\d. -]+A100 100 .*L.*A52 52 .*Z$/);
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
