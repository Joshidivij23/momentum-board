/**
 * Swipe rules for phone cards (src/components/Card.jsx, under 640px): right = Done, left = Close.
 * A touch counts as a swipe only once it has moved AXIS_SLOP px and more sideways than up/down, so vertical
 * scrolling still works. Letting go past COMMIT_SHARE of the card's width, or after a quick flick, commits;
 * otherwise (or after flicking back) it springs back.
 *
 * Plain ESM with no imports so Node tests can load it directly.
 */

export const AXIS_SLOP = 6; // px before a touch is treated as a swipe or a scroll (under Safari's own ~10px scroll start)
export const COMMIT_SHARE = 0.28;
export const FLICK_SPEED = 0.5; // px per ms
export const FLICK_MIN = 30; // px a flick must have moved the card

/** 'x' (swipe), 'y' (scroll) or null (not moved far enough to tell yet). */
export function lockAxis(dx, dy, slop = AXIS_SLOP) {
  if (Math.hypot(dx, dy) < slop) return null;
  return Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
}

/** How far the card follows the finger: 0 in a direction that's switched off, never past the card's width. */
export function swipeOffset(dx, width, { left = true, right = true } = {}) {
  if ((dx > 0 && !right) || (dx < 0 && !left)) return 0;
  return Math.max(-width, Math.min(width, dx));
}

/** 'done' (right), 'close' (left) or null (spring back) for an offset on a card `width` px wide; `velocity` in px/ms. */
export function swipeResult(offset, width, velocity = 0) {
  if (!(width > 0)) return null;
  const speed = velocity * Math.sign(offset); // positive = still moving outwards
  if (speed <= -FLICK_SPEED) return null; // flicked back: changed your mind
  const flicked = speed >= FLICK_SPEED && Math.abs(offset) >= FLICK_MIN;
  if (!flicked && Math.abs(offset) < width * COMMIT_SHARE) return null;
  return offset > 0 ? 'done' : 'close';
}

/** 0 at rest → 1 at the commit point (drives the label's fade and scale while dragging). */
export function swipeProgress(offset, width, share = COMMIT_SHARE) {
  if (!(width > 0)) return 0;
  return Math.min(1, Math.abs(offset) / (width * share));
}
