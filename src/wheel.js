/**
 * Geometry and motion for the phone nav wheel (src/components/PhoneNav.jsx). Angles are degrees, 0 = top,
 * clockwise. `spin` is how far the whole ring is turned; item i sits at i * step + spin.
 *
 * Plain ESM with no imports so Node tests can load it directly.
 */

export const ITEM = 64; // bubble diameter, px
export const MAX_DIAMETER = 340;
export const WIDTH_SHARE = 0.8;
export const TAU_MS = 325; // how quickly a flick slows down (time constant of the decay)

const mod = (a, n) => ((a % n) + n) % n;

/** Wheel diameter for a screen width, and the radius of the ring the bubble centres sit on (inset so none clip). */
export function wheelSize(viewportWidth) {
  const diameter = Math.min(viewportWidth * WIDTH_SHARE, MAX_DIAMETER);
  return { diameter, radius: diameter / 2 - ITEM / 2 };
}

export const step = (n) => 360 / n;

/** Distance between neighbouring bubble centres on the ring. */
export const chord = (radius, n) => 2 * radius * Math.sin(Math.PI / n);

/** Index of the item closest to the top for a given spin. */
export const topIndex = (n, spin) => mod(Math.round(-spin / step(n)), n);

/** Spin that puts the nearest item exactly at the top. */
export const snapSpin = (n, spin) => Math.round(spin / step(n)) * step(n);

/** Spin that brings item i to the top, by the shortest turn from `current`. */
export function spinFor(i, n, current) {
  const target = -i * step(n);
  const delta = mod(target - current + 180, 360) - 180;
  return current + delta;
}

/** Signed smallest difference b - a, in (-180, 180]. */
export const angleDelta = (a, b) => {
  const d = mod(b - a + 180, 360) - 180;
  return d === -180 ? 180 : d;
};

/** Pointer position -> angle around the centre (0 = top, clockwise). */
export const pointerAngle = (dx, dy) => (Math.atan2(dx, -dy) * 180) / Math.PI;

/**
 * Where a flick ends: it coasts velocity * TAU further (degrees per ms), then lands on the nearest item, so the
 * wheel always stops with one item exactly at the top.
 */
export const releaseTarget = (n, spin, velocity) => snapSpin(n, spin + velocity * TAU_MS);

/** Smooth ease towards the target: fast at first, then gently slowing (exponential decay). */
export const decay = (from, to, elapsedMs) => to - (to - from) * Math.exp(-elapsedMs / TAU_MS);
