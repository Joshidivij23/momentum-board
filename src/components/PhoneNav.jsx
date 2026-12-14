import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PAGES } from '../pages.js';
import {
  angleDelta,
  decay,
  dragPlaces,
  inDragZone,
  outsideDeadZone,
  pastSlop,
  placeAngle,
  placeLook,
  pointerAngle,
  polar,
  releaseAction,
  releaseTarget,
  ringRadius,
  rubberBand,
  selectedIndex,
} from '../wheel.js';
import Icon from './Icon.jsx';

/**
 * Phone nav (screens under 640px; the sidebar is hidden there by CSS). One floating glass bubble shows the
 * current page, with a round + (new card) beside it; tapping the bubble opens a corner dial of every page. Its centre
 * sits just off the bottom corner on the holding hand's side (prefs.menuHand), so the thumb stays inside the arc and
 * the names sit outside it. Drag anywhere below the big title to spin (a flick coasts, then settles on a page, which then opens by
 * itself), or tap a bubble or a name to go there. The list runs Home to All and does not loop. A tap on empty space,
 * a swipe down from above the drag surface, or Escape closes it. Reduced motion: the dial follows your finger but doesn't coast or animate.
 */

const N = PAGES.length;
// Names that don't fit beside the dial.
const SHORT = { offers: 'Offers', board: 'All' };
const BUBBLE = 42; // px; the selected one is SELECTED
const SELECTED = 52;
const NAME_GAP = 12; // px from a bubble's edge to its name
const VELOCITY_WINDOW_MS = 100;
const OPEN_DELAY_MS = 300; // after a spin lands, before that page opens
const LANDED = 0.1; // places from the spot that count as landed (the last bit of the glide is very slow)

const reducedMotion = () => document.documentElement.dataset.motion === 'reduce';

export default function PhoneNav({ page, counts, onGo, onAdd, hand = 'right' }) {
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
          hand={hand}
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

function NavWheel({ page, counts, hand, onGo, onClose }) {
  const startIndex = Math.max(0, PAGES.findIndex((p) => p.id === page));
  const posRef = useRef(startIndex);
  const dialRef = useRef(null); // zero-size box at the dial's centre; everything on the arc is placed from it
  const dialogRef = useRef(null);
  const anim = useRef(0);
  const openTimer = useRef(0);
  const drag = useRef(null); // the touch in progress: { id, x, y, inZone, onPage, lastAngle, raw, moved, samples }
  const dragged = useRef(false);
  const [top, setTop] = useState(startIndex);

  /** Place every bubble, name and tick for list position `pos`. */
  const apply = (pos) => {
    posRef.current = pos;
    const dial = dialRef.current;
    if (!dial) return;
    const r = ringRadius(dialogRef.current.clientWidth);
    const sel = selectedIndex(N, pos);
    const show = (el, k) => {
      const look = placeLook(k);
      el.style.opacity = look.visible ? look.opacity : 0;
      el.style.pointerEvents = look.visible ? '' : 'none';
    };
    dial.querySelectorAll('.nav-item').forEach((el, i) => {
      const k = i - pos;
      const { x, y } = polar(r, placeAngle(k, hand));
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      show(el, k);
    });
    dial.querySelectorAll('.nav-name').forEach((el, i) => {
      const k = i - pos;
      const a = placeAngle(k, hand);
      const { x, y } = polar(r + (i === sel ? SELECTED : BUBBLE) / 2 + NAME_GAP, a);
      // Anchored away from the centre: text runs outward from the bubble.
      const anchor = Math.cos((a * Math.PI) / 180) < 0 ? '-100%' : '0';
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(${anchor}, -50%)`;
      show(el, k);
    });
    dial.querySelectorAll('.nav-tick').forEach((el, i) => {
      const k = i + 0.5 - pos;
      const a = placeAngle(k, hand);
      const { x, y } = polar(r, a);
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${a.toFixed(1)}deg) translate(-50%, -50%)`;
      el.style.opacity = placeLook(k).visible ? 1 : 0;
    });
    setTop((prev) => (prev === sel ? prev : sel));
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
    const from = posRef.current;
    const t0 = performance.now();
    const frame = (now) => {
      const v = decay(from, target, now - t0);
      if (landed && Math.abs(target - v) < LANDED) {
        landed();
        landed = null;
      }
      if (Math.abs(target - v) < 0.002) return apply(target);
      apply(v);
      anim.current = requestAnimationFrame(frame);
    };
    anim.current = requestAnimationFrame(frame);
  };

  // Start with the current page selected; lock page scroll; focus the current page's bubble.
  useLayoutEffect(() => {
    apply(posRef.current);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.querySelector('[aria-current="page"]')?.focus({ preventScroll: true });
    const onResize = () => apply(posRef.current);
    window.addEventListener('resize', onResize);
    return () => {
      stop();
      window.removeEventListener('resize', onResize);
      document.body.style.overflow = overflow;
    };
  }, []);

  /* ---------- one touch at a time: below the title it spins, above it a swipe down closes ---------- */

  const centre = () => {
    const r = dialRef.current.getBoundingClientRect();
    return [r.left, r.top];
  };

  /** Angle of the finger around the dial's centre, or null inside the dead zone (where it jumps about). */
  const angleAt = (e) => {
    const [cx, cy] = centre();
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    return outsideDeadZone(dx, dy) ? pointerAngle(dx, dy) : null;
  };

  const onDown = (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const inZone = inDragZone(e.clientY, dialogRef.current.clientHeight);
    if (inZone) stop();
    dragged.current = false;
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      inZone,
      onPage: !!e.target.closest('.nav-item, .nav-name'),
      lastAngle: angleAt(e),
      raw: posRef.current,
      moved: false,
      samples: [{ t: performance.now(), pos: posRef.current }],
    };
  };

  const onMove = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved) {
      if (!pastSlop(e.clientX - d.x, e.clientY - d.y)) return;
      d.moved = true;
      dragged.current = true; // the click that follows is not a tap
      if (d.inZone) dialogRef.current.setPointerCapture?.(e.pointerId); // keeps spinning off the ring
    }
    if (!d.inZone) return; // above the drag surface: only a swipe down counts, on release
    const a = angleAt(e);
    if (a != null && d.lastAngle != null) d.raw += dragPlaces(angleDelta(d.lastAngle, a), hand);
    d.lastAngle = a; // null in the dead zone: counting starts again once the finger moves out
    const pos = rubberBand(N, d.raw);
    const now = performance.now();
    d.samples.push({ t: now, pos });
    while (d.samples.length > 2 && now - d.samples[0].t > VELOCITY_WINDOW_MS) d.samples.shift();
    apply(pos);
  };

  /** Coast, snap to a page, and open it after OPEN_DELAY_MS (unless it's this page or the system took the touch). */
  const release = (d, e) => {
    const first = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const dt = last.t - first.t;
    const velocity = dt > 0 && performance.now() - last.t < 80 ? (last.pos - first.pos) / dt : 0;
    const target = releaseTarget(N, posRef.current, reducedMotion() ? 0 : velocity);
    const landedOn = PAGES[target].id;
    const open = () => {
      openTimer.current = setTimeout(() => onGo(landedOn), OPEN_DELAY_MS);
    };
    glide(target, e.type === 'pointerup' && landedOn !== page ? open : undefined);
  };

  const onUp = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const action = releaseAction({ inZone: d.inZone, moved: d.moved, dy: e.clientY - d.y, onPage: d.onPage });
    if (action === 'spin') release(d, e);
    else if (action === 'close' && e.type === 'pointerup') onClose();
    // 'open': the bubble's or name's own click opens it.
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const forward = e.key === 'ArrowRight' || e.key === 'ArrowDown';
      const next = selectedIndex(N, top + (forward ? 1 : -1));
      glide(next);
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

  const tap = (id) => !dragged.current && onGo(id);

  return (
    <div
      ref={dialogRef}
      className={`nav-overlay hand-${hand}`}
      role="dialog"
      aria-modal="true"
      aria-label="Pages"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onKeyDown={onKeyDown}
    >
      <p className="nav-dial-title" aria-hidden="true">
        {PAGES[top].title}
      </p>
      <p className="nav-overlay-hint">Drag anywhere below or tap a page · tap empty space to close</p>
      <div ref={dialRef} className="nav-dial">
        {PAGES.slice(1).map((p) => (
          <span key={p.id} className="nav-tick" aria-hidden="true" />
        ))}
        {PAGES.map((p, i) => (
          <button
            key={p.id}
            data-index={i}
            className={`nav-item ${i === top ? 'is-top' : ''} ${p.id === page ? 'is-current' : ''}`}
            aria-current={p.id === page ? 'page' : undefined}
            aria-label={`${p.title}${counts[p.id] != null ? `, ${counts[p.id]}` : ''}`}
            // Tab or a screen reader moving to a page off the arc turns the dial to it.
            onFocus={() => !drag.current && i !== selectedIndex(N, posRef.current) && glide(i)}
            onClick={() => tap(p.id)}
          >
            <Icon name={p.id} size={i === top ? 24 : 20} weight={i === top ? 'fill' : 'regular'} />
            {counts[p.id] != null && <span className="nav-count">{counts[p.id]}</span>}
          </button>
        ))}
        {/* The bubbles already say these names, so screen readers skip them. */}
        {PAGES.map((p, i) => (
          <span
            key={p.id}
            className={`nav-name ${i === top ? 'is-top' : ''}`}
            aria-hidden="true"
            onClick={() => tap(p.id)}
          >
            {SHORT[p.id] ?? p.title}
          </span>
        ))}
      </div>
    </div>
  );
}
