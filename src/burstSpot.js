/**
 * Where the points pop-up (Burst.jsx) starts: at the finished card, but never so low that the toast pinned to the
 * bottom of the screen would cover it. Plain ESM with no imports so Node tests can load it directly.
 */

// px kept clear at the bottom: the toast's offset + height (two lines on desktop; on phones it sits above the nav
// pill, plus the largest safe-area inset), a small gap, and the part of the "+N" that hangs below its start point.
export const TOAST_CLEARANCE = { phone: 200, desktop: 140 };

/** Start height of the pop-up for a card centred at `y`. */
export const burstY = (y, viewportHeight, phone) =>
  Math.min(y, viewportHeight - TOAST_CLEARANCE[phone ? 'phone' : 'desktop']);
