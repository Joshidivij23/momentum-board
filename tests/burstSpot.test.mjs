// Points pop-up placement (src/burstSpot.js). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { TOAST_CLEARANCE, burstY } from '../src/burstSpot.js';

test('a card high on the screen keeps its pop-up where it is', () => {
  assert.equal(burstY(300, 844, true), 300);
  assert.equal(burstY(300, 900, false), 300);
});

test('a card under the toast gets its pop-up lifted above the toast, on phone and desktop', () => {
  assert.equal(burstY(800, 844, true), 844 - TOAST_CLEARANCE.phone);
  assert.equal(burstY(880, 900, false), 900 - TOAST_CLEARANCE.desktop);
  // Phone toasts sit higher (above the nav pill), so they need more room.
  assert.ok(TOAST_CLEARANCE.phone > TOAST_CLEARANCE.desktop);
});
