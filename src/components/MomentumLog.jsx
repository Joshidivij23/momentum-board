import { COLUMNS, PROGRESS, TYPES, formatTime } from '../lib.js';
import Icon from './Icon.jsx';

const columnTitle = (id) => COLUMNS.find((c) => c.id === id)?.title ?? id;

export default function MomentumLog({ entries, totalCompleted, onUndo }) {
  const pointsToday = entries.reduce((sum, e) => sum + e.points, 0);

  return (
    <aside className="momentum">
      <div className="momentum-head">
        <h2>
          <Icon name="momentum" size={18} weight="fill" /> Today's momentum
        </h2>
        <span className="momentum-sum">
          {entries.length} step{entries.length === 1 ? '' : 's'} · +{pointsToday} pts
        </span>
      </div>

      {entries.length === 0 ? (
        <div className="momentum-empty">
          <p>Nothing logged yet today.</p>
          <p className="muted">
            Queue a role, apply, follow up or finish anything, and it lands here.
            {totalCompleted > 0 && ` (${totalCompleted} completed all-time)`}
          </p>
        </div>
      ) : (
        <ol className="timeline">
          {entries.map((e) => (
            <li key={e.entryId} className="timeline-item">
              <span className="timeline-dot" />
              <div className="timeline-body">
                <div className="timeline-row">
                  <time>{formatTime(e.completedAt)}</time>
                  <span className="pts">+{e.points}</span>
                </div>
                <p className="timeline-title">
                  {(TYPES[e.type] ?? TYPES.other).icon} {e.title}
                </p>
                <div className="timeline-row muted">
                  <span>{e.progress ? PROGRESS[e.column]?.label : `Done, from ${columnTitle(e.column)}`}</span>
                  <button className="link-btn" onClick={() => onUndo(e.entryId)}>
                    undo
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}
