// Phone card swipe rules (src/swipe.js). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { AXIS_SLOP, FLICK_MIN, FLICK_SPEED, lockAxis, swipeOffset, swipeProgress, swipeResult } from '../src/swipe.js';

test('small moves are undecided; then the bigger direction wins', () => {
  assert.equal(lockAxis(3, 4), null);
  assert.equal(lockAxis(AXIS_SLOP, 2), 'x');
  assert.equal(lockAxis(-12, 3), 'x');
  assert.equal(lockAxis(4, 15), 'y'); // a scroll stays a scroll
  assert.equal(lockAxis(8, 8), 'y'); // a diagonal counts as scrolling
});

test('the card follows the finger, but not in a switched-off direction or past its width', () => {
  assert.equal(swipeOffset(50, 300), 50);
  assert.equal(swipeOffset(-500, 300), -300);
  assert.equal(swipeOffset(-80, 300, { left: false }), 0);
  assert.equal(swipeOffset(80, 300, { left: false }), 80);
});

test('past 28% of the width commits; less springs back', () => {
  assert.equal(swipeResult(83, 300), null);
  assert.equal(swipeResult(85, 300), 'done');
  assert.equal(swipeResult(-85, 300), 'close');
  assert.equal(swipeResult(-50, 300), null);
  assert.equal(swipeResult(200, 0), null);
});

test('a quick flick commits sooner; a tiny twitch does not', () => {
  assert.equal(swipeResult(FLICK_MIN, 300, FLICK_SPEED), 'done');
  assert.equal(swipeResult(-FLICK_MIN, 300, -FLICK_SPEED), 'close');
  assert.equal(swipeResult(FLICK_MIN, 300, FLICK_SPEED - 0.1), null);
  assert.equal(swipeResult(FLICK_MIN - 1, 300, 2), null);
});

test('flicking back cancels, even past the commit point', () => {
  assert.equal(swipeResult(150, 300, -FLICK_SPEED), null);
  assert.equal(swipeResult(-150, 300, FLICK_SPEED), null);
  assert.equal(swipeResult(150, 300, -0.1), 'done'); // just slowing down
});

test('progress grows to 1 at the commit point and stays there', () => {
  assert.equal(swipeProgress(0, 300), 0);
  assert.equal(swipeProgress(-42, 300).toFixed(3), '0.500');
  assert.equal(swipeProgress(90, 300), 1);
  assert.equal(swipeProgress(290, 300), 1);
  assert.equal(swipeProgress(50, 0), 0);
});
