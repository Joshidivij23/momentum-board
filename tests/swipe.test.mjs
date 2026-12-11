// Phone card swipe rules (src/swipe.js). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { AXIS_SLOP, lockAxis, swipeOffset, swipeProgress, swipeResult } from '../src/swipe.js';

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

test('past 40% of the width commits; less springs back', () => {
  assert.equal(swipeResult(119, 300), null);
  assert.equal(swipeResult(120, 300), 'done');
  assert.equal(swipeResult(-120, 300), 'close');
  assert.equal(swipeResult(-50, 300), null);
  assert.equal(swipeResult(200, 0), null);
});

test('progress grows to 1 at the commit point and stays there', () => {
  assert.equal(swipeProgress(0, 300), 0);
  assert.equal(swipeProgress(-60, 300), 0.5);
  assert.equal(swipeProgress(120, 300), 1);
  assert.equal(swipeProgress(290, 300), 1);
  assert.equal(swipeProgress(50, 0), 0);
});
