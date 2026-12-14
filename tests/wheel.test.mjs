// Phone nav corner dial geometry and motion (src/wheel.js). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STEP,
  STRETCH,
  angleDelta,
  decay,
  dialCentre,
  dragPlaces,
  inDragZone,
  outsideDeadZone,
  pastSlop,
  placeAngle,
  placeLook,
  pointerAngle,
  polar,
  releaseAction,
  releaseTarget,
  ringRadius,
  rubberBand,
  selectedIndex,
} from '../src/wheel.js';

const N = 10; // Home … All (src/pages.js)
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} != ${b}`);

/** Screen position of page i when the list is at `pos`. */
const at = (i, pos, hand, w = 390, h = 844) => {
  const c = dialCentre(w, h, hand);
  const p = polar(ringRadius(w), placeAngle(i - pos, hand));
  return { x: c.x + p.x, y: c.y + p.y };
};

test('the ring radius is 52% of the width, at most 210px', () => {
  close(ringRadius(390), 202.8);
  assert.equal(ringRadius(500), 210);
});

test('the centre sits 8px past the side of the holding hand, 96px above the bottom (plus the safe-area inset)', () => {
  assert.deepEqual(dialCentre(390, 844), { x: 398, y: 748 });
  assert.deepEqual(dialCentre(390, 844, 'right', 34), { x: 398, y: 714 });
  assert.deepEqual(dialCentre(390, 844, 'left'), { x: -8, y: 748 });
});

test('the selected spot is 18 degrees from straight up, toward the open side; pages are 22 degrees apart', () => {
  assert.equal(placeAngle(0, 'right'), -108); // up and to the left
  assert.equal(placeAngle(0, 'left'), -72); // up and to the right
  assert.equal(placeAngle(1, 'right') - placeAngle(0, 'right'), -STEP);
  assert.equal(placeAngle(1, 'left') - placeAngle(0, 'left'), STEP);
});

test('the left hand is the mirror image of the right', () => {
  for (const pos of [0, 2.5, 7]) {
    for (let i = 0; i < N; i++) {
      const r = at(i, pos, 'right');
      const l = at(i, pos, 'left');
      close(l.x, 390 - r.x, `x of ${i} at ${pos}`);
      close(l.y, r.y, `y of ${i} at ${pos}`);
    }
  }
  assert.equal(dragPlaces(10, 'left'), -dragPlaces(10, 'right'));
});

test('dragging turns the ring with the finger, for both hands', () => {
  for (const hand of ['right', 'left']) {
    // The finger turns from page 1's spot to the selected spot: page 1 must end up selected.
    const turn = angleDelta(placeAngle(1, hand), placeAngle(0, hand));
    const pos = dragPlaces(turn, hand);
    close(pos, 1, hand);
    assert.equal(placeAngle(1 - pos, hand), placeAngle(0, hand));
  }
});

test('the list is clamped: it does not loop, and gives only a little past either end', () => {
  assert.equal(selectedIndex(N, -3), 0);
  assert.equal(selectedIndex(N, 12), N - 1);
  assert.equal(rubberBand(N, 4.3), 4.3); // inside the list: untouched
  for (const over of [0.1, 1, 5, 50]) {
    const low = rubberBand(N, -over);
    const high = rubberBand(N, N - 1 + over);
    assert.ok(low < 0 && low >= -STRETCH, `low end ${low}`);
    assert.ok(high > N - 1 && high <= N - 1 + STRETCH, `high end ${high}`);
  }
  assert.ok(rubberBand(N, -2) < rubberBand(N, -1)); // pulling further still moves it a little
  assert.equal(releaseTarget(N, -0.3, -0.05), 0); // a hard flick off either end lands on the end page
  assert.equal(releaseTarget(N, 9.3, 0.05), N - 1);
});

test('after a flick the selected page is where it coasts to, rounded to a page', () => {
  assert.equal(releaseTarget(N, 2, 0), 2); // let go without a flick: stays
  assert.equal(releaseTarget(N, 2.4, 0), 2);
  assert.equal(releaseTarget(N, 2.3, 0.01), 6); // 2.3 + 0.01 * 325 = 5.55
  assert.equal(releaseTarget(N, 5, -0.01), 2); // 5 - 3.25 = 1.75
  const slow = releaseTarget(N, 3, 0.002);
  const fast = releaseTarget(N, 3, 0.01);
  assert.ok(fast > slow);
});

test('pages within 3.6 places show, fading with distance', () => {
  assert.deepEqual(placeLook(0), { visible: true, opacity: 1 });
  assert.equal(placeLook(3.6).visible, true);
  assert.equal(placeLook(3.7).visible, false);
  assert.ok(placeLook(1).opacity > placeLook(2).opacity && placeLook(2).opacity > placeLook(3).opacity);
  assert.equal(placeLook(-2).opacity, placeLook(2).opacity);
});

test('every page can be selected and then sits fully on screen, both hands, phone widths 360 to 430px', () => {
  for (let w = 360; w <= 430; w += 10) {
    for (const hand of ['right', 'left']) {
      for (let i = 0; i < N; i++) {
        const { x, y } = at(i, i, hand, w, 700);
        assert.ok(x - 26 >= 0 && x + 26 <= w, `page ${i} off screen at ${w}px (${hand})`);
        assert.ok(y - 26 >= 0, `page ${i} above the screen at ${w}px`);
      }
    }
  }
});

test('the ease reaches the target and never overshoots', () => {
  let prev = 0;
  for (let t = 0; t <= 3000; t += 16) {
    const v = decay(0, 3, t);
    assert.ok(v >= prev - 1e-9 && v <= 3);
    prev = v;
  }
  assert.ok(3 - decay(0, 3, 3000) < 0.001);
});

test('pointer angles: 0 to the right, clockwise on screen; deltas wrap', () => {
  assert.equal(Math.round(pointerAngle(10, 0)), 0);
  assert.equal(Math.round(pointerAngle(0, -10)), -90);
  assert.equal(Math.round(pointerAngle(-10, 0)), 180);
  assert.equal(angleDelta(170, -170), 20);
  assert.equal(angleDelta(-170, 170), -20);
});

test('the drag surface is everything below the big title (the lower 60% of the screen)', () => {
  assert.equal(inDragZone(844 * 0.4, 844), true);
  assert.equal(inDragZone(500, 844), true); // empty space inside the arc
  assert.equal(inDragZone(840, 844), true); // under the arc, near the bottom edge
  assert.equal(inDragZone(120, 844), false); // the title and hint
  assert.equal(inDragZone(337, 844), false);
  // The selected bubble and its name are always on the surface, so they can be dragged too.
  for (const h of [568, 700, 844, 932]) {
    for (const hand of ['right', 'left']) assert.ok(inDragZone(at(4, 4, hand, 390, h).y - 26 - 20, h), `selected page above the surface at ${h}px`);
  }
});

test('near the centre the angle is ignored; it counts again once the finger is 56px out', () => {
  assert.equal(outsideDeadZone(0, 0), false);
  assert.equal(outsideDeadZone(-30, -40), false); // 50px
  assert.equal(outsideDeadZone(-40, -40), true); // 56.6px
  assert.equal(outsideDeadZone(-56, 0), true);
});

test('a touch that does not move is a tap: on empty space it closes, on a page that page opens', () => {
  const still = pastSlop(0, 0);
  assert.equal(still, false);
  assert.equal(pastSlop(3, 4), false); // 5px: still a tap
  assert.equal(pastSlop(6, 0), true);
  assert.equal(releaseAction({ inZone: true, moved: still, dy: 0, onPage: false }), 'close');
  assert.equal(releaseAction({ inZone: false, moved: still, dy: 0, onPage: false }), 'close');
  assert.equal(releaseAction({ inZone: true, moved: still, dy: 0, onPage: true }), 'open');
});

test('on the drag surface any move spins, even straight down; above it only a swipe down closes', () => {
  assert.equal(releaseAction({ inZone: true, moved: true, dy: 200, onPage: false }), 'spin');
  assert.equal(releaseAction({ inZone: true, moved: true, dy: 0, onPage: true }), 'spin');
  assert.equal(releaseAction({ inZone: false, moved: true, dy: 80, onPage: false }), 'close');
  assert.equal(releaseAction({ inZone: false, moved: true, dy: 20, onPage: false }), 'none');
  assert.equal(releaseAction({ inZone: false, moved: true, dy: -80, onPage: false }), 'none');
});
