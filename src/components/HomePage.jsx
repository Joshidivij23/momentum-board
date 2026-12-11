import { formatAge, formatDue } from '../lib.js';
import { fitOf } from '../careerOps.js';
import { FitBadge, ScoreBar, TypeChip } from './Badges.jsx';
import { PostingRow, SkeletonRows, isNewJob, newestPostings } from './CareerOpsTrays.jsx';
import { splitTitle } from './Card.jsx';
import Icon from './Icon.jsx';
import Swipeable, { usePhone } from './Swipeable.jsx';
import WeekStrip from './WeekStrip.jsx';

const DAY = 864e5;
const FOLLOW_UP_AFTER_DAYS = 7;
const NEW_POSTINGS_ON_HOME = 3;

const dueInDays = (dateStr, now) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d) - today) / DAY);
};

const fit = (c) => (c.co ? fitOf(c.co).score : -1);

/** Deadlines within 3 days first, then Queue by fit (career-ops score or estimate), then whatever has waited longest. */
export function topToAct(cards, now, limit = 5) {
  const pool = cards.filter((c) => c.column === 'ideas' || c.column === 'deadlines');
  const urgency = (c) => (c.dueDate && dueInDays(c.dueDate, now) <= 3 ? 0 : 1);
  return [...pool]
    .sort(
      (a, b) =>
        urgency(a) - urgency(b) ||
        (urgency(a) === 0 ? a.dueDate.localeCompare(b.dueDate) : 0) ||
        fit(b) - fit(a) ||
        a.lastTouched - b.lastTouched
    )
    .slice(0, limit);
}

/** Everything in Follow-up, plus applications that have been quiet for a week. */
export function followUps(cards, now) {
  const quiet = (c) => c.column === 'applied' && now - c.lastTouched >= FOLLOW_UP_AFTER_DAYS * DAY;
  return cards.filter((c) => c.column === 'follow-up' || quiet(c));
}

/** Top 5 only: `n` is the row's number, `swipe` { onDone, onClose } the phone swipe (same actions as on board cards). */
function Row({ card, now, why, action, swipe, n }) {
  const { role, company } = splitTitle(card);
  const phone = usePhone();
  const Tag = phone && swipe ? 'div' : 'li';
  const row = (
    <Tag className="home-row" data-nav="" tabIndex={0}>
      {n && (
        <span className="home-n" aria-hidden="true">
          {n}
        </span>
      )}
      <div className="home-row-main">
        <button className="home-row-title" onClick={action.open}>
          {role}
          {company && <span className="muted"> @ {company}</span>}
        </button>
        <div className="job-meta">
          <TypeChip type={card.type} />
          {card.co && <FitBadge job={card.co} />}
          {card.co?.freshness && (
            <span className="source-label">
              <Icon name="clock" size={14} />
              {card.co.freshness.label.replace(/ · first seen$/, '')}
            </span>
          )}
          <span className="source-label">{why}</span>
          {card.dueDate && (
            <span className="source-label">
              <Icon name="calendar" size={14} />
              {formatDue(card.dueDate, now)}
            </span>
          )}
        </div>
        {card.co && <ScoreBar job={card.co} />}
      </div>
      <button className="btn btn-next" onClick={action.run}>
        {action.icon && <Icon name={action.icon} size={16} />}
        {action.label}
      </button>
    </Tag>
  );

  // Phones: the list item becomes the swipe wrapper and the row inside it moves. Desktop is unchanged.
  if (Tag === 'li') return row;
  return (
    <Swipeable as="li" canClose={card.column !== 'offers'} onDone={swipe.onDone} onClose={swipe.onClose}>
      {row}
    </Swipeable>
  );
}

export default function HomePage({
  cards,
  now,
  feed,
  onBoard,
  dismissed,
  onOpen,
  onAction,
  onComplete,
  onCloseCard,
  onAdd,
  onGo,
  deadlines = [],
}) {
  const top = topToAct(cards, now);
  const follow = followUps(cards, now);
  const fresh = feed ? newestPostings(feed, onBoard, dismissed, NEW_POSTINGS_ON_HOME) : [];

  const applyAction = (c) => ({ open: () => onOpen(c), run: () => onOpen(c), icon: c.co ? 'apply' : null, label: c.co ? 'Apply' : 'Open' });
  const followAction = (c) =>
    c.type === 'job'
      ? { open: () => onOpen(c), run: () => onAction(c, 'followed'), icon: 'check', label: 'Followed up' }
      : { open: () => onOpen(c), run: () => onOpen(c), label: 'Open' };

  return (
    <div className="home">
      <WeekStrip deadlines={deadlines} cards={cards} now={now} onGo={onGo} />

      <section className="home-section home-panel top5">
        <div className="home-head">
          <h2>
            <span className="head-icon">
              <Icon name="spotlight" size={18} weight="fill" />
            </span>
            Top 5 to act on today
          </h2>
          <button className="link-btn" onClick={() => onGo('queue')}>
            See the whole queue
          </button>
        </div>
        {top.length === 0 ? (
          <p className="empty">Your queue is clear. Add roles from Postings, or wait for career-ops evaluations.</p>
        ) : (
          <ol className="home-list">
            {top.map((c, i) => (
              <Row
                key={c.id}
                n={i + 1}
                card={c}
                now={now}
                why={c.column === 'deadlines' ? 'Deadline' : `In queue ${formatAge(now - c.createdAt)}`}
                action={applyAction(c)}
                swipe={{ onDone: (r) => onComplete(c.id, r, { undo: true, instant: true }), onClose: () => onCloseCard(c.id) }}
              />
            ))}
          </ol>
        )}
      </section>

      <section className="home-section">
        <div className="home-head">
          <h2>Newest postings</h2>
          <button className="link-btn" onClick={() => onGo('postings')}>
            See all postings
          </button>
        </div>
        {!feed ? (
          <SkeletonRows count={3} />
        ) : fresh.length === 0 ? (
          <p className="empty">No new postings waiting.</p>
        ) : (
          <ul className="co-list home-postings">
            {fresh.map((j) => (
              <PostingRow key={j.key} job={j} isNew={isNewJob(feed, j)} onAdd={onAdd} />
            ))}
          </ul>
        )}
      </section>

      <section className="home-section">
        <div className="home-head">
          <h2>Follow-ups</h2>
          <button className="link-btn" onClick={() => onGo('follow-up')}>
            Open Follow-up
          </button>
        </div>
        {follow.length === 0 ? (
          <p className="empty">No follow-ups right now.</p>
        ) : (
          <ul className="home-list">
            {follow.map((c) => (
              <Row
                key={c.id}
                card={c}
                now={now}
                why={c.column === 'follow-up' ? 'Follow-up' : `Applied, quiet for ${formatAge(now - c.lastTouched)}`}
                action={followAction(c)}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
