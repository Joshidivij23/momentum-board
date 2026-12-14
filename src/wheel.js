/**
 * Geometry and motion for the phone nav corner dial (src/components/PhoneNav.jsx). The dial's centre sits just off
 * the bottom corner on the holding hand's side, so only about a quarter of the ring shows and the thumb stays inside
 * the arc. `pos` is a place on the page list (0 = Home … n - 1 = All, fractions while it moves); the page at `pos`
 * sits at the selected spot. Angles are screen degrees: 0 = right, clockwise (y points down), as Math.atan2 gives.
 *
 * Plain ESM with no imports so Node tests can load it directly.
 */

export const STEP = 22; // degrees between neighbouring pages
export const TILT = 18; // the selected spot: degrees from straight up, toward the open side of the screen
export const EDGE = 8; // px the centre sits past the side of the screen
export const LIFT = 96; // px from the bottom of the screen (plus the safe-area inset) up to the centre
export const SHOW = 3.6; // pages further than this many places from the selection are not drawn
export const STRETCH = 0.4; // most places the list gives when pulled past either end
export const TAU_MS = 325; // how quickly a flick slows down (time constant of the decay)
export const DRAG_TOP = 0.4; // the drag surface is the screen below this share of its height (under the big title)
export const DEAD_ZONE = 56; // px around the centre where the angle jumps about, so moves there are ignored
export const TAP_SLOP = 6; // px of movement before a touch counts as a drag
export const SWIPE_CLOSE = 60; // px down, starting above the drag surface, to close

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mod = (a, n) => ((a % n) + n) % n;

/** Radius of the circle the bubble centres sit on. */
export const ringRadius = (viewportWidth) => Math.min(0.52 * viewportWidth, 210);

/** Where the dial's centre is on screen: just past the side edge of the holding hand, LIFT px up from the bottom. */
export const dialCentre = (viewportWidth, viewportHeight, hand = 'right', bottomInset = 0) => ({
  x: hand === 'left' ? -EDGE : viewportWidth + EDGE,
  y: viewportHeight - LIFT - bottomInset,
});

/**
 * Angle of the spot k places past the selection (k = index - pos). Right hand: the selection is up and to the left,
 * later pages run down the arc toward the left edge. The left hand is the mirror image.
 */
export const placeAngle = (k, hand = 'right') => (hand === 'left' ? -90 + TILT + k * STEP : -90 - TILT - k * STEP);

/** Point at `radius` and `angle`, relative to the centre. */
export const polar = (radius, angle) => {
  const a = (angle * Math.PI) / 180;
  return { x: radius * Math.cos(a), y: radius * Math.sin(a) };
};

/** A page k places from the selection: drawn only within SHOW places, fading with distance. */
export const placeLook = (k) => ({ visible: Math.abs(k) <= SHOW, opacity: 1 - Math.min(Math.abs(k), 4) * 0.2 });

/** Pointer position (relative to the centre) -> angle. */
export const pointerAngle = (dx, dy) => (Math.atan2(dy, dx) * 180) / Math.PI;

/** Signed smallest difference b - a, in (-180, 180]. */
export const angleDelta = (a, b) => {
  const d = mod(b - a + 180, 360) - 180;
  return d === -180 ? 180 : d;
};

/** Places the list moves when a finger turns `deg` around the centre, so the ring follows the finger. */
export const dragPlaces = (deg, hand = 'right') => (hand === 'left' ? -deg : deg) / STEP;

/** Index of the page nearest the selected spot. The list does not loop. */
export const selectedIndex = (n, pos) => clamp(Math.round(pos), 0, n - 1);

/** Pulled past either end, the list gives a little (never more than STRETCH places) instead of stopping dead. */
export function rubberBand(n, raw) {
  const over = raw < 0 ? raw : raw > n - 1 ? raw - (n - 1) : 0;
  if (!over) return raw;
  const give = STRETCH * (1 - Math.exp(-Math.abs(over) / STRETCH));
  return over < 0 ? -give : n - 1 + give;
}

/**
 * Where a flick ends: it coasts velocity * TAU further (places per ms), then lands on the nearest page, never past
 * either end.
 */
export const releaseTarget = (n, pos, velocity) => selectedIndex(n, pos + velocity * TAU_MS);

/** Whether a touch at clientY starts on the drag surface (anywhere below the title, empty space included). */
export const inDragZone = (clientY, viewportHeight) => clientY >= viewportHeight * DRAG_TOP;

/** Whether a finger at (dx, dy) from the centre is far enough out for its angle to count. */
export const outsideDeadZone = (dx, dy) => Math.hypot(dx, dy) >= DEAD_ZONE;

/** Whether a finger has moved (dx, dy) far enough from where it went down to stop being a tap. */
export const pastSlop = (dx, dy) => Math.hypot(dx, dy) >= TAP_SLOP;

/**
 * What a finger lifting does. `moved`: it went past the tap slop at some point. `dy`: px down from where it started.
 * `onPage`: it started on a bubble or a name. On the drag surface a move spins ('spin'); above it only a swipe
 * down closes. A tap on a page is left to that page's click ('open'); a tap on empty space closes.
 */
export function releaseAction({ inZone, moved, dy, onPage }) {
  if (moved) return inZone ? 'spin' : dy > SWIPE_CLOSE ? 'close' : 'none';
  return onPage ? 'open' : 'close';
}

/** Smooth ease towards the target: fast at first, then gently slowing (exponential decay). */
export const decay = (from, to, elapsedMs) => to - (to - from) * Math.exp(-elapsedMs / TAU_MS);
