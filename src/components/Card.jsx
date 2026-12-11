import { memo, useRef } from 'react';
import { COLUMNS, TYPES, ageEnergy, ageStyle, ageTier, formatAge, formatDue } from '../lib.js';
import { cleanTitle, freshnessTitle, isBlocker } from '../careerOps.js';
import { FitBadge, ScoreBar, TypeChip } from './Badges.jsx';
import Icon from './Icon.jsx';
import Swipeable, { usePhone } from './Swipeable.jsx';

const TIER_COPY = {
  fresh: 'Fresh',
  calm: 'Settling in',
  lively: 'Waiting a while',
  radiant: 'Ready when you are',
};

const scoreTitle = (parts) =>
  parts
    ? `Score breakdown — title ${parts.title}, skills ${parts.skills}, eligibility ${parts.eligibility}, ` +
      `recency ${parts.recency}, location ${parts.location}`
    : 'Match score (0–100)';

/** "Role @ Company" titles split into two lines; career-ops cards carry both fields already. */
export function splitTitle(card) {
  if (card.co?.title) return { role: cleanTitle(card.co.title), company: card.co.company ?? '' };
  const at = card.title.lastIndexOf(' @ ');
  return at > 0 ? { role: cleanTitle(card.title.slice(0, at)), company: card.title.slice(at + 3) } : { role: cleanTitle(card.title), company: '' };
}

/** The single chip a card shows: real blockers first, then closed/due/soft warnings. Hover lists the rest. */
function chipFor(card, now) {
  const flags = card.co?.flags ?? [];
  const all = flags.map((f) => f.label);
  const tip = (extra) => [extra, ...all].filter(Boolean).join(' · ');
  const blocker = flags.find(isBlocker);
  if (blocker) return { cls: 'blocker', icon: 'warn', text: blocker.label, title: tip(blocker.quote) };
  if (card.co?.status === 'skipped') return { cls: 'blocker', text: 'Hard reject', title: tip() };
  if (card.status === 'closed') return { cls: 'closed', icon: 'lock', text: 'Closed', title: card.closedAt ? `Closed ${card.closedAt}` : 'No longer listed' };
  if (card.dueDate) return { cls: 'due', icon: 'calendar', text: formatDue(card.dueDate, now), title: tip() };
  if (flags.length) return { cls: 'warn', icon: 'warn', text: flags[0].label, title: tip(flags[0].quote) };
  if (card.warnings?.length) return { cls: 'blocker', icon: 'warn', text: 'No sponsorship', title: card.warnings.join('; ') };
  if (card.status === 'unverified') return { cls: 'unverified', icon: 'broken', text: 'Unverified link', title: "The apply link didn't load when checked" };
  return null;
}

const DONE = { id: 'done', icon: 'check', label: 'Done' };

/** One next step per card, based on where it sits. Everything else is in the ⋯ menu or the detail panel. */
export function nextAction(card) {
  const isJob = card.type === 'job';
  switch (card.column) {
    case 'ideas':
      if (card.co?.cvFile && !card.cvOpenedAt) return { id: 'cv', icon: 'cv', label: 'Open CV' };
      return isJob ? { id: 'applied', icon: 'applied', label: 'Applied' } : DONE;
    case 'applied':
      return { id: 'follow-up', icon: 'follow-up', label: 'Follow up' };
    case 'follow-up':
      return isJob ? { id: 'followed', icon: 'check', label: 'Followed up' } : DONE;
    default:
      return DONE;
  }
}

function Card({
  card,
  now,
  spotlight,
  completing,
  dragging,
  onOpen,
  onEdit,
  onDelete,
  onComplete,
  onCloseCard,
  onMove,
  onAction,
  onDismissSpotlight,
  onDragStart,
  onDragEnd,
}) {
  const ref = useRef(null);
  const energy = ageEnergy(card, now);
  const tier = ageTier(energy);
  const type = TYPES[card.type] ?? TYPES.other;
  const untouched = now - card.lastTouched;
  const closed = card.status === 'closed';
  const { role, company } = splitTitle(card);
  const chip = chipFor(card, now);
  const next = nextAction(card);
  const rect = () => ref.current?.getBoundingClientRect();

  const run = (id) => (id === 'done' ? onComplete(rect()) : onAction(id));
  const phone = usePhone();

  // Shortcuts while the card has focus (Tab or j/k): o/Enter open, a applied, s skip, d done, e edit, 1–6 move.
  const onKeyDown = (e) => {
    if (e.target.closest('select, input, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    let handled = true;
    if ((k === 'enter' && e.target === e.currentTarget) || k === 'o') onOpen();
    else if (k === 'a' && card.column !== 'applied') onAction('applied');
    else if (k === 's') onMove('offers');
    else if (k === 'd') onComplete(rect());
    else if (k === 'e') onEdit();
    else if (k === 'n') run(next.id);
    else if (/^[1-6]$/.test(k)) onMove(COLUMNS[Number(k) - 1].id);
    else handled = false;
    if (handled) e.preventDefault();
  };

  const classes = [
    'card',
    closed && 'closed',
    `tier-${tier}`,
    spotlight && 'spotlight',
    completing && 'completing',
    dragging && 'dragging',
  ]
    .filter(Boolean)
    .join(' ');

  // Beside the ⋯ menu on wide screens, inside it on phones.
  const moveSelect = (
    <select
      className="move-select"
      value=""
      aria-label="Move to page"
      title="Move to… (keys 1–6)"
      onChange={(e) => e.target.value && onMove(e.target.value)}
    >
      <option value="">Move…</option>
      {COLUMNS.filter((c) => c.id !== card.column).map((c) => (
        <option key={c.id} value={c.id}>
          {c.title}
        </option>
      ))}
    </select>
  );

  const article = (
    <article
      id={`card-${card.id}`}
      data-card-id={card.id}
      data-nav=""
      tabIndex={0}
      ref={ref}
      className={classes}
      style={ageStyle(energy)}
      draggable={!completing && !phone}
      onKeyDown={onKeyDown}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', card.id);
        e.dataTransfer.effectAllowed = 'move';
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onDoubleClick={onEdit}
      aria-label={`${role}${company ? ` at ${company}` : ''}`}
    >
      {spotlight && (
        <button className="spotlight-badge" onClick={onDismissSpotlight} title="Dismiss (Esc)">
          <Icon name="spotlight" size={14} weight="fill" />
          Start here
        </button>
      )}

      <div className="card-top">
        <button className="card-title-btn" onClick={onOpen} draggable={false} title="Open details">
          <h3 className="card-title">{role}</h3>
        </button>
        <span
          className="age"
          title={`${type.label} · ${TIER_COPY[tier]} · untouched for ${formatAge(untouched)}`}
        >
          <span className="age-dot" />
          {formatAge(untouched)}
        </span>
      </div>
      {company && <p className="card-company">{company}</p>}

      <div className="job-meta">
        <TypeChip type={card.type} />
        {card.co ? (
          <FitBadge job={card.co} />
        ) : (
          card.score != null && (
            <span className="score-badge" title={scoreTitle(card.scoreParts)}>
              {card.score}
            </span>
          )
        )}
        {card.co?.freshness && (
          <span className="source-label" title={freshnessTitle(card.co.freshness)}>
            <Icon name="clock" size={14} />
            {card.co.freshness.label.replace(/ · first seen$/, '')}
          </span>
        )}
        {chip && (
          <span className={`status-badge ${chip.cls}`} title={chip.title}>
            <Icon name={chip.icon} size={14} />
            {chip.text}
          </span>
        )}
      </div>

      {card.co ? <ScoreBar job={card.co} /> : card.score != null && <ScoreBar score={card.score} max={100} />}

      <div className="card-actions">
        {next.id === 'cv' ? (
          <a
            className="btn btn-next"
            href={`/${card.co.cvFile}`}
            target="_blank"
            rel="noreferrer"
            draggable={false}
            onClick={() => onAction('cv')}
          >
            <Icon name={next.icon} size={16} />
            {next.label}
          </a>
        ) : (
          <button className="btn btn-next" onClick={() => run(next.id)} disabled={completing} draggable={false}>
            <Icon name={next.icon} size={16} />
            {next.label}
          </button>
        )}

        <div className="card-actions-right">
          {!phone && moveSelect}
          <details className="more-menu">
            <summary className="icon-btn" aria-label="More actions" title="More">
              <Icon name="more" size={20} weight="bold" />
            </summary>
            <div className="more-menu-list" onClick={(e) => e.currentTarget.parentElement.removeAttribute('open')}>
              <button onClick={onOpen}>
                <Icon name="external" size={16} />
                Open details
              </button>
              {next.id !== 'done' && (
                <button onClick={() => onComplete(rect())}>
                  <Icon name="check" size={16} />
                  Done (archive, +pts)
                </button>
              )}
              <button onClick={onEdit}>
                <Icon name="edit" size={16} />
                Edit
              </button>
              {phone && <div onClick={(e) => e.stopPropagation()}>{moveSelect}</div>}
              <button className="danger" onClick={onDelete}>
                <Icon name="trash" size={16} />
                Delete
              </button>
            </div>
          </details>
        </div>
      </div>
    </article>
  );

  // Phones: swipe right = Done, left = Move to Closed (see Swipeable.jsx). Desktop is unchanged.
  if (!phone) return article;
  return (
    <Swipeable
      canClose={card.column !== 'offers'}
      disabled={completing}
      onDone={(r) => onComplete(r, { undo: true, instant: true })}
      onClose={onCloseCard}
    >
      {article}
    </Swipeable>
  );
}

/** Redrawn only when what it shows changes. Its handlers must always call the latest ones (Column's `live`). */
const SHOWN = ['card', 'now', 'spotlight', 'completing', 'dragging'];
export default memo(Card, (a, b) => SHOWN.every((k) => a[k] === b[k]));
