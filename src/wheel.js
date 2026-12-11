/**
 * Geometry and motion for the phone nav wheel (src/components/PhoneNav.jsx). Angles are degrees, 0 = the
 * selected spot at the top, clockwise. `spin` is how far the whole ring is turned; item i sits at i * step + spin.
 *
 * Plain ESM with no imports so Node tests can load it directly.
 */

export const ITEM = 44; // icon button, px
export const MAX_DIAMETER = 288;
export const WIDTH_SHARE = 0.66;
export const FAN_OUT = 36; // px from the raised segment to the middle of the labels (connector + half a label)
// The dial is drawn 220 units wide: ring 52–100 from the centre; the selected segment is raised to 108.
export const DIAL = { size: 220, inner: 52, outer: 100, mid: 76, raised: 108 };
export const TAU_MS = 325; // how quickly a flick slows down (time constant of the decay)

const mod = (a, n) => ((a % n) + n) % n;

/** Dial diameter for a screen width, the radius of the circle the icon centres sit on, and that of the label arc. */
export function wheelSize(viewportWidth) {
  const diameter = Math.min(viewportWidth * WIDTH_SHARE, MAX_DIAMETER);
  const unit = diameter / DIAL.size;
  return { diameter, radius: unit * DIAL.mid, fanRadius: unit * DIAL.raised + FAN_OUT };
}

/** Outline of one ring segment (dial units), centred on 3 o'clock, with a gap each side. */
export function segmentPath(n, gapDeg = 1.4) {
  const half = ((180 / n - gapDeg) * Math.PI) / 180;
  const at = (radius, a) => `${(radius * Math.cos(a)).toFixed(2)} ${(radius * Math.sin(a)).toFixed(2)}`;
  const { inner, outer } = DIAL;
  return `M${at(outer, -half)}A${outer} ${outer} 0 0 1 ${at(outer, half)}L${at(inner, half)}A${inner} ${inner} 0 0 0 ${at(inner, -half)}Z`;
}

// Angle and size of the labels 0, 1, 2 and 3 places from the selected spot, so upright labels never overlap.
const FAN_ANGLE = [0, 41, 58, 70];
const FAN_SCALE = [1, 0.85, 0.72, 0.6];

/** Look of label i on the arc above the dial: shrinks and fades away from the selected spot, gone past two places. */
export function fanStyle(i, n, spin) {
  const o = angleDelta(0, i * step(n) + spin) / step(n); // places clockwise of the selected spot
  const away = Math.abs(o);
  const at = Math.min(Math.floor(away), 2);
  const between = (list) => list[at] + (list[at + 1] - list[at]) * Math.min(away - at, 1);
  return {
    angle: Math.sign(o) * between(FAN_ANGLE), // 0 = straight up, clockwise
    scale: between(FAN_SCALE),
    opacity: Math.max(0, 1 - away * 0.325),
    visible: away < 2.6,
  };
}

export const step = (n) => 360 / n;

/** Distance between neighbouring bubble centres on the ring. */
export const chord = (radius, n) => 2 * radius * Math.sin(Math.PI / n);

/** Index of the item closest to the selected spot for a given spin. */
export const topIndex = (n, spin) => mod(Math.round(-spin / step(n)), n);

/** Spin that puts the nearest item exactly at the selected spot. */
export const snapSpin = (n, spin) => Math.round(spin / step(n)) * step(n);

/** Spin that brings item i to the selected spot, by the shortest turn from `current`. */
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
 * wheel always stops with one item exactly at the selected spot.
 */
export const releaseTarget = (n, spin, velocity) => snapSpin(n, spin + velocity * TAU_MS);

/** Smooth ease towards the target: fast at first, then gently slowing (exponential decay). */
export const decay = (from, to, elapsedMs) => to - (to - from) * Math.exp(-elapsedMs / TAU_MS);
