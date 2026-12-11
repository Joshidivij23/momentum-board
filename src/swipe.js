/**
 * Swipe rules for phone cards (src/components/Card.jsx, under 640px): right = Done, left = Close.
 * A touch counts as a swipe only once it has moved AXIS_SLOP px and more sideways than up/down, so vertical
 * scrolling still works. Letting go past COMMIT_SHARE of the card's width commits; otherwise it springs back.
 *
 * Plain ESM with no imports so Node tests can load it directly.
 */

export const AXIS_SLOP = 10; // px before a touch is treated as either a swipe or a scroll
export const COMMIT_SHARE = 0.4;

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

/** 'done' (right), 'close' (left) or null (spring back) for an offset on a card `width` px wide. */
export function swipeResult(offset, width, share = COMMIT_SHARE) {
  if (!(width > 0) || Math.abs(offset) < width * share) return null;
  return offset > 0 ? 'done' : 'close';
}

/** 0 at rest → 1 at the commit point (drives the label's fade and scale while dragging). */
export function swipeProgress(offset, width, share = COMMIT_SHARE) {
  if (!(width > 0)) return 0;
  return Math.min(1, Math.abs(offset) / (width * share));
}
