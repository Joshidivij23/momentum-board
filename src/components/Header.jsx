import { useEffect, useRef } from 'react';
import { account, cloudOn, signOut } from '../cloud.js';
import { SyncBadge } from './SyncUi.jsx';
import Icon from './Icon.jsx';
import trishul from '../../pwa/icons/icon.svg'; // the app icon (scripts/make-icons.mjs)

/* global __PUBLIC__ */
const THEMES = [
  ['system', 'Auto'],
  ['light', 'Light'],
  ['dark', 'Dark'],
];
const HANDS = [
  ['right', 'Right'],
  ['left', 'Left'],
];

/**
 * Theme, motion, which hand holds the phone (the phone page dial sits in that corner) and "Your data" (whole-board export / import) live in one small menu so the header keeps
 * room for what you use daily.
 */
function DisplayMenu({ prefs, onTheme, onToggleMotion, onHand, onExport, onImport, onSignIn, signedOut }) {
  const ref = useRef(null);
  const fileRef = useRef(null);
  const closeMenu = () => ref.current?.removeAttribute('open');
  useEffect(() => {
    const close = (e) => ref.current?.open && !ref.current.contains(e.target) && ref.current.removeAttribute('open');
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  return (
    <details className="display-menu" ref={ref}>
      <summary className="btn btn-quiet icon-only" aria-label="Display settings" title="Theme, motion and your data">
        <Icon name={prefs.theme} size={18} />
      </summary>
      <div className="popover" role="group" aria-label="Display settings">
        <p className="popover-label">Theme</p>
        <div className="segmented" role="radiogroup" aria-label="Theme">
          {THEMES.map(([id, label]) => (
            <button key={id} role="radio" aria-checked={prefs.theme === id} onClick={() => onTheme(id)}>
              <Icon name={id} size={16} />
              {label}
            </button>
          ))}
        </div>
        <label className="switch-row">
          <span>
            Reduce motion
            <small className="muted">No glow, bursts or movement</small>
          </span>
          <input type="checkbox" role="switch" checked={!!prefs.reduceMotion} onChange={onToggleMotion} />
        </label>
        <p className="popover-label">Menu hand</p>
        <div className="segmented two" role="radiogroup" aria-label="Menu hand">
          {HANDS.map(([id, label]) => (
            <button key={id} role="radio" aria-checked={(prefs.menuHand ?? 'right') === id} onClick={() => onHand(id)}>
              {label}
            </button>
          ))}
        </div>
        <p className="popover-label">Your data</p>
        <div className="data-links">
          {account && <small className="muted">Syncing as {account.email}</small>}
          {cloudOn && (!account || signedOut) && (
            <button
              className="link-btn"
              onClick={() => {
                closeMenu();
                onSignIn();
              }}
            >
              <Icon name="refresh" size={14} /> {account ? 'Sign in again…' : 'Sign in to sync…'}
            </button>
          )}
          {account && (
            <button className="link-btn" onClick={signOut} title="This device keeps its copy of the board">
              <Icon name="lock" size={14} /> Sign out
            </button>
          )}
          <button
            className="link-btn"
            onClick={() => {
              closeMenu();
              onExport();
            }}
          >
            <Icon name="download" size={14} /> Export board (.json)
          </button>
          <button className="link-btn" onClick={() => fileRef.current?.click()}>
            <Icon name="upload" size={14} /> Import…
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = ''; // the same file can be picked again
              if (!f) return;
              closeMenu();
              onImport(f);
            }}
          />
        </div>
      </div>
    </details>
  );
}

/** Level bar, streak and today's count: in Home's hero, and in the header on other pages (wider screens). */
export function Stats({ level, points, streak, doneToday, todayCount, bumpKey }) {
  return (
    <div className="stats">
      <div className="level" title={`${points} total points · ${level.need - level.into} to level ${level.level + 1}`}>
        <span className="level-badge" key={`lvl-${level.level}`}>
          LV <strong>{level.level}</strong>
        </span>
        <div className="xp">
          <div className="xp-meta">
            <span>{points} pts</span>
            <span className="muted">
              {level.into}/{level.need}
            </span>
          </div>
          <div className="xp-track">
            <div className="xp-fill" style={{ transform: `scaleX(${level.pct})` }} />
            {/* re-keyed on each completion so the flash animation replays */}
            {bumpKey > 0 && <span className="xp-flash" key={bumpKey} />}
          </div>
        </div>
      </div>

      <span
        className={`chip streak ${doneToday ? 'lit' : streak ? 'pending' : ''}`}
        title={
          doneToday
            ? 'Streak secured for today'
            : streak
              ? 'Complete something today to keep your streak'
              : 'Complete a task to start a streak'
        }
      >
        <Icon name="streak" size={16} weight={doneToday ? 'fill' : 'regular'} className="flame" />
        <strong>{streak}</strong>
        <span>day{streak === 1 ? '' : 's'}</span>
      </span>

      <span className="chip" title="Steps completed today">
        <Icon name="today" size={16} />
        <strong>{todayCount}</strong>
        <span>today</span>
      </span>
    </div>
  );
}

export default function Header({
  stats,
  onSurprise,
  onAdd,
  prefs,
  onTheme,
  onToggleMotion,
  onHand,
  onExport,
  onImport,
  onSignIn,
  sync,
}) {
  return (
    <header className="header">
      <div className="brand">
        <span className="brand-icon" aria-hidden="true">
          <img src={trishul} alt="" width="36" height="36" />
        </span>
        <div>
          <h1>Momentum Board</h1>
          <p className="tagline">Small moves, every day.</p>
        </div>
      </div>

      {stats}

      <div className="header-actions">
        {/* The public build has no server until you sign in, so nothing to show here. */}
        {(!__PUBLIC__ || account) && <SyncBadge sync={sync} />}
        <DisplayMenu
          prefs={prefs}
          onTheme={onTheme}
          onToggleMotion={onToggleMotion}
          onHand={onHand}
          onExport={onExport}
          onImport={onImport}
          onSignIn={onSignIn}
          signedOut={sync.status === 'signed-out'}
        />
        <button className="btn btn-quiet" onClick={onSurprise} title="Spotlight a random card to start with">
          <Icon name="surprise" size={18} />
          <span className="hide-sm">Surprise me</span>
        </button>
        <button className="btn btn-primary header-add" onClick={onAdd}>
          <Icon name="plus" size={16} weight="bold" />
          New card
        </button>
      </div>
    </header>
  );
}
