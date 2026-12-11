import { useEffect, useRef, useState } from 'react';
import { lockAxis, swipeOffset, swipeProgress, swipeResult } from '../swipe.js';
import Icon from './Icon.jsx';

/**
 * Phone swipe (under 640px) around a board card or a Home row: right = Done, left = Move to Closed (rules in src/swipe.js).
 * Its last child is the part that moves. While dragging, styles are written straight to the DOM once per frame
 * (no React re-render), so it keeps up with the finger. Touch and pen only; a mostly vertical move stays a scroll.
 * Reduced motion: no spring or slide, the card just returns or the action runs.
 */

const PHONE = '(max-width: 639px)';
const SPRING_MS = 260; // spring back when let go before the commit point
const SLIDE_MS = 200; // slide off before Done / Close runs
const RESET_MS = 600; // if the item is still here after its action (e.g. an example card), bring it back
const SPRING = 'cubic-bezier(0.34, 1.3, 0.64, 1)'; // small overshoot
const SLIDE = 'cubic-bezier(0.4, 0, 1, 1)';

const reducedMotion = () => document.documentElement.dataset.motion === 'reduce';

/** True under 640px; follows rotation and window resizes. */
export function usePhone() {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches);
  useEffect(() => {
    const mq = window.matchMedia(PHONE);
    const onChange = () => setPhone(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return phone;
}

export default function Swipeable({ as: Tag = 'div', className = '', canClose = true, disabled = false, onDone, onClose, children }) {
  const root = useRef(null);
  const gesture = useRef(null); // { id, x, y, axis, width, offset }
  const frame = useRef(0);
  const timers = useRef([]);
  const swiped = useRef(false); // swallows the click that ends a swipe

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      timers.current.forEach(clearTimeout);
    },
    []
  );

  const later = (fn, ms) => timers.current.push(setTimeout(fn, ms));

  /** One frame: where the item sits, which colour shows, how strong the label is, and whether it would commit. */
  const paint = (x, width) => {
    const el = root.current;
    const item = el?.lastElementChild;
    if (!item) return;
    item.style.transform = x ? `translate3d(${x}px, 0, 0)` : '';
    el.dataset.dir = x > 0 ? 'done' : x < 0 ? 'close' : '';
    el.style.setProperty('--p', swipeProgress(x, width).toFixed(3));
    el.classList.toggle('armed', swipeResult(x, width) !== null);
  };

  /** Animate to `x` over `ms` with `ease`, then run `then` (instant with reduced motion). */
  const settle = (x, width, ms, ease, then) => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    const el = root.current;
    el.classList.remove('swiping');
    if (reducedMotion()) {
      paint(0, width); // no slide: the item stays put until the action removes or moves it
      return then?.();
    }
    el.style.setProperty('--settle', `${ms}ms ${ease}`);
    el.classList.add('settling');
    paint(x, width);
    later(() => {
      el.classList.remove('settling');
      then?.();
    }, ms);
  };

  /** Run Done/Close after the slide; if the item is still on screen afterwards, spring it back. */
  const commit = (action, width) => {
    const x = action === 'done' ? width : -width;
    settle(x, width, SLIDE_MS, SLIDE, () => {
      if (action === 'done') onDone(root.current?.getBoundingClientRect());
      else onClose();
      later(() => root.current && settle(0, width, SPRING_MS, SPRING), RESET_MS);
    });
  };

  const handlers = {
    onPointerDown: (e) => {
      if (disabled || e.pointerType === 'mouse' || e.target.closest('select, input, textarea, details[open]')) return;
      if (root.current.classList.contains('settling')) return;
      gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: null, width: root.current.offsetWidth, offset: 0 };
      swiped.current = false;
    },
    onPointerMove: (e) => {
      const g = gesture.current;
      if (!g || g.id !== e.pointerId) return;
      g.axis ??= lockAxis(e.clientX - g.x, e.clientY - g.y);
      if (g.axis === 'y') {
        gesture.current = null; // a scroll: leave it to the browser
        return;
      }
      if (g.axis !== 'x') return;
      if (!swiped.current) {
        swiped.current = true;
        root.current.classList.add('swiping');
        root.current.setPointerCapture?.(e.pointerId);
      }
      g.offset = swipeOffset(e.clientX - g.x, g.width, { left: canClose });
      if (!frame.current) {
        frame.current = requestAnimationFrame(() => {
          frame.current = 0;
          if (gesture.current) paint(gesture.current.offset, gesture.current.width);
        });
      }
    },
    onPointerUp: (e) => {
      const g = gesture.current;
      if (!g || g.id !== e.pointerId) return;
      gesture.current = null;
      if (g.axis !== 'x') return;
      const result = e.type === 'pointerup' ? swipeResult(g.offset, g.width) : null;
      if (result) commit(result, g.width);
      else settle(0, g.width, SPRING_MS, SPRING);
    },
    onClickCapture: (e) => {
      if (!swiped.current) return;
      swiped.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
  handlers.onPointerCancel = handlers.onPointerUp;

  return (
    <Tag ref={root} className={`swipe ${className}`} {...handlers}>
      <div className="swipe-under" aria-hidden="true">
        <span className="swipe-label swipe-label-done">
          <Icon name="check" size={22} weight="bold" />
          Done
        </span>
        {canClose && (
          <span className="swipe-label swipe-label-close">
            Move to Closed
            <Icon name="offers" size={22} weight="bold" />
          </span>
        )}
      </div>
      {children}
    </Tag>
  );
}
