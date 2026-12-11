import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PAGES } from '../pages.js';
import { DIAL, angleDelta, decay, fanStyle, pointerAngle, releaseTarget, segmentPath, snapSpin, spinFor, step, topIndex } from '../wheel.js';
import Icon from './Icon.jsx';

/**
 * Phone nav (screens under 640px; the sidebar is hidden there by CSS). One floating glass bubble shows the
 * current page, with a round + (new card) beside it; tapping the bubble opens a dial of every page: a ring of icons with a metal knob, and the page names
 * on an arc above it. Drag to spin (a flick coasts, then settles with one item at the top, which then opens by itself),
 * or tap an icon or a name to go there. Tap outside, swipe down outside, or Escape closes it.
 * Reduced motion: the wheel follows your finger but doesn't coast or animate, and the overlay only fades.
 */

const N = PAGES.length;
// Names that don't fit beside the dial.
const SHORT = { offers: 'Offers', board: 'All' };
const SEGMENT = segmentPath(N);
const TAP_SLOP = 6; // px of movement before a touch counts as a drag
const SWIPE_CLOSE = 60; // px down on the backdrop to close
const VELOCITY_WINDOW_MS = 100;
const OPEN_DELAY_MS = 300; // after a spin lands, before that page opens
const LANDED_DEG = 2; // close enough to the spot to count as landed (the last bit of the glide is very slow)

const reducedMotion = () => document.documentElement.dataset.motion === 'reduce';

export default function PhoneNav({ page, counts, onGo, onAdd }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const current = PAGES.find((p) => p.id === page) ?? PAGES[0];

  // The wheel exists only under 640px: close it if the screen grows past that (e.g. rotating a tablet).
  useEffect(() => {
    if (!open) return undefined;
    const mq = window.matchMedia('(min-width: 640px)');
    const onChange = () => mq.matches && setOpen(false);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [open]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <>
      <div className="phone-dock">
        <button
          ref={triggerRef}
          className="phone-nav-bubble glass"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`${current.title}${counts[current.id] != null ? `, ${counts[current.id]}` : ''}. Open page wheel`}
          onClick={() => setOpen(true)}
        >
          <Icon name={current.id} size={18} weight="fill" />
          <span>{current.title}</span>
          {counts[current.id] != null && <span className="count">{counts[current.id]}</span>}
          <Icon name="caret-down" size={14} className="phone-nav-caret" />
        </button>
        <button className="phone-add glass" aria-label="New card" onClick={onAdd}>
          <Icon name="plus" size={22} weight="bold" />
        </button>
      </div>
      {open && (
        <NavWheel
          page={page}
          counts={counts}
          onGo={(id) => {
            close();
            onGo(id);
          }}
          onClose={close}
        />
      )}
    </>
  );
}

function NavWheel({ page, counts, onGo, onClose }) {
  const startIndex = Math.max(0, PAGES.findIndex((p) => p.id === page));
  const spinRef = useRef(-startIndex * step(N));
  const ringRef = useRef(null);
  const fanRef = useRef(null);
  const wheelRef = useRef(null);
  const dialogRef = useRef(null);
  const anim = useRef(0);
  const openTimer = useRef(0);
  const drag = useRef(null); // { id, x, y, lastAngle, moved, samples: [{t, spin}] }
  const dragged = useRef(false);
  const backdrop = useRef(null);
  const [top, setTop] = useState(startIndex);

  const apply = (spin) => {
    spinRef.current = spin;
    ringRef.current?.style.setProperty('--spin', `${spin}deg`);
    [...(fanRef.current?.children ?? [])].forEach((el, i) => {
      const f = fanStyle(i, N, spin);
      const a = (f.angle * Math.PI) / 180;
      const x = `calc(var(--fan-r) * ${Math.sin(a).toFixed(4)})`;
      const y = `calc(var(--fan-r) * ${(-Math.cos(a)).toFixed(4)})`;
      el.style.transform = `translate(-50%, -50%) translate(${x}, ${y}) scale(${f.scale})`;
      el.style.opacity = f.opacity;
      el.style.visibility = f.visible ? 'visible' : 'hidden';
    });
    const t = topIndex(N, spin);
    setTop((prev) => (prev === t ? prev : t));
  };

  /** Stop gliding, and don't open a page that was about to open. */
  const stop = () => {
    cancelAnimationFrame(anim.current);
    clearTimeout(openTimer.current);
  };

  /** Ease to `target` (exponential decay), calling `landed` once it's there; instant with reduced motion. */
  const glide = (target, landed) => {
    stop();
    if (reducedMotion()) {
      apply(target);
      landed?.();
      return;
    }
    const from = spinRef.current;
    const t0 = performance.now();
    const frame = (now) => {
      const v = decay(from, target, now - t0);
      if (landed && Math.abs(target - v) < LANDED_DEG) {
        landed();
        landed = null;
      }
      if (Math.abs(target - v) < 0.05) return apply(target);
      apply(v);
      anim.current = requestAnimationFrame(frame);
    };
    anim.current = requestAnimationFrame(frame);
  };

  // Start with the current page selected; lock page scroll; focus the current page's icon.
  useLayoutEffect(() => {
    apply(spinRef.current);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.querySelector('[aria-current="page"]')?.focus({ preventScroll: true });
    return () => {
      stop();
      document.body.style.overflow = overflow;
    };
  }, []);

  /* ---------- spinning (pointer events on the wheel) ---------- */

  const centre = () => {
    const r = wheelRef.current.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };

  const onWheelDown = (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    stop();
    const [cx, cy] = centre();
    dragged.current = false;
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      lastAngle: pointerAngle(e.clientX - cx, e.clientY - cy),
      moved: false,
      samples: [{ t: performance.now(), spin: spinRef.current }],
    };
  };

  const onWheelMove = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < TAP_SLOP) return;
      d.moved = true;
      dragged.current = true; // the click that follows is not a tap
      wheelRef.current.setPointerCapture?.(e.pointerId);
    }
    const [cx, cy] = centre();
    const a = pointerAngle(e.clientX - cx, e.clientY - cy);
    const spin = spinRef.current + angleDelta(d.lastAngle, a);
    d.lastAngle = a;
    const now = performance.now();
    d.samples.push({ t: now, spin });
    while (d.samples.length > 2 && now - d.samples[0].t > VELOCITY_WINDOW_MS) d.samples.shift();
    apply(spin);
  };

  const onWheelUp = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.moved) return; // a tap: the icon's own click handles it
    const first = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const dt = last.t - first.t;
    const velocity = dt > 0 && performance.now() - last.t < 80 ? (last.spin - first.spin) / dt : 0;
    const target = reducedMotion() ? snapSpin(N, spinRef.current) : releaseTarget(N, spinRef.current, velocity);
    const landedOn = PAGES[topIndex(N, target)].id;
    const open = () => {
      openTimer.current = setTimeout(() => onGo(landedOn), OPEN_DELAY_MS);
    };
    // Landing back on the page you're on, or a touch the system took away, opens nothing.
    glide(target, e.type === 'pointerup' && landedOn !== page ? open : undefined);
  };

  /* ---------- closing: tap outside, swipe down outside, Escape ---------- */

  const outside = (e) => !e.target.closest('.nav-wheel, .nav-fan-label');
  const onBackdropDown = (e) => {
    backdrop.current = outside(e) ? { y: e.clientY, x: e.clientX } : null;
  };
  const onBackdropUp = (e) => {
    const b = backdrop.current;
    backdrop.current = null;
    if (!b || !outside(e)) return;
    const dy = e.clientY - b.y;
    const moved = Math.hypot(e.clientX - b.x, dy);
    if (moved < TAP_SLOP || dy > SWIPE_CLOSE) onClose();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const forward = e.key === 'ArrowRight' || e.key === 'ArrowDown';
      const next = (top + (forward ? 1 : -1) + N) % N;
      glide(spinFor(next, N, spinRef.current));
      dialogRef.current?.querySelector(`[data-index="${next}"]`)?.focus({ preventScroll: true });
    } else if (e.key === 'Tab') {
      // Keep focus inside the dialog.
      const items = [...dialogRef.current.querySelectorAll('button:not([tabindex="-1"])')];
      const at = items.indexOf(document.activeElement);
      const next = items[(at + (e.shiftKey ? -1 : 1) + items.length) % items.length];
      e.preventDefault();
      next?.focus();
    }
  };

  const topPage = PAGES[top];

  return (
    <div
      ref={dialogRef}
      className="nav-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Pages"
      onPointerDown={onBackdropDown}
      onPointerUp={onBackdropUp}
      onKeyDown={onKeyDown}
    >
      <div
        ref={wheelRef}
        className="nav-wheel"
        onPointerDown={onWheelDown}
        onPointerMove={onWheelMove}
        onPointerUp={onWheelUp}
        onPointerCancel={onWheelUp}
      >
        <div ref={ringRef} className="nav-ring" style={{ '--spin': `${-startIndex * step(N)}deg` }}>
          <svg className="nav-dial" viewBox={[-DIAL.size / 2, -DIAL.size / 2, DIAL.size, DIAL.size].join(' ')} aria-hidden="true">
            <defs>
              <radialGradient id="dial-seg" gradientUnits="userSpaceOnUse" cx="0" cy="0" r={DIAL.outer}>
                <stop offset="0.5" stopColor="#1f1f23" />
                <stop offset="1" stopColor="#303036" />
              </radialGradient>
              <radialGradient id="dial-top" gradientUnits="userSpaceOnUse" cx="0" cy="0" r={DIAL.outer}>
                <stop offset="0.5" stopColor="#46464e" />
                <stop offset="1" stopColor="#64646e" />
              </radialGradient>
              <linearGradient id="dial-holo" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#eef0a2" />
                <stop offset="0.55" stopColor="#c9c8f0" />
                <stop offset="1" stopColor="#d9dadd" />
              </linearGradient>
            </defs>
            {PAGES.map((p, i) => (
              <g key={p.id} transform={`rotate(${i * step(N) - 90})`}>
                <path
                  className={`nav-seg ${i === top ? 'is-top' : ''}`}
                  d={SEGMENT}
                  onClick={() => !dragged.current && onGo(p.id)}
                />
              </g>
            ))}
          </svg>
          {PAGES.map((p, i) => (
            <button
              key={p.id}
              data-index={i}
              className={`nav-bubble ${i === top ? 'is-top' : ''} ${p.id === page ? 'is-current' : ''}`}
              style={{ '--a': `${i * step(N)}deg` }}
              aria-current={p.id === page ? 'page' : undefined}
              aria-label={`${p.title}${counts[p.id] != null ? `, ${counts[p.id]}` : ''}`}
              onClick={() => !dragged.current && onGo(p.id)}
            >
              <Icon name={p.id} size={22} weight={p.id === page || i === top ? 'fill' : 'regular'} />
              {counts[p.id] != null && <span className="nav-bubble-count">{counts[p.id]}</span>}
            </button>
          ))}
        </div>
        <button
          className="nav-wheel-centre"
          aria-label={`Open ${topPage.title}`}
          onClick={() => !dragged.current && onGo(topPage.id)}
          tabIndex={-1}
        >
          <Icon name={topPage.id} size={26} weight="fill" />
        </button>
      </div>
      <span className="nav-connector" aria-hidden="true" />
      {/* The icons on the dial already say these names, so screen readers skip the list. */}
      <div ref={fanRef} className="nav-fan" aria-hidden="true">
        {PAGES.map((p, i) => (
          <span key={p.id} className={`nav-fan-label ${i === top ? 'is-top' : ''}`} onClick={() => onGo(p.id)}>
            {SHORT[p.id] ?? p.title}
          </span>
        ))}
      </div>
      <p className="nav-overlay-hint">Spin to a page or tap it · tap outside to close</p>
    </div>
  );
}
