import { useState } from 'react';
import { fitOf, freshnessTitle } from '../careerOps.js';
import { FitBadge, FlagChip, ScoreBar } from './Badges.jsx';
import Icon from './Icon.jsx';
import { usePhone } from './Swipeable.jsx';
import AddPosting from './AddPosting.jsx';

const NEW_DAYS = 2;

/** Newest posting first; ties go to whichever the scan found most recently. */
const age = (j) => j.freshness?.ageDays ?? Infinity;
const byNewest = (a, b) => age(a) - age(b) || (b.freshness?.firstSeen ?? '').localeCompare(a.freshness?.firstSeen ?? '');
const byBest = (a, b) => fitOf(b).score - fitOf(a).score || byNewest(a, b);

export const isNewJob = (feed, j) =>
  (j.freshness?.firstSeen ?? '') > new Date(Date.parse(feed.generatedAt) - NEW_DAYS * 864e5).toISOString().slice(0, 10);

/** Postings that are still waiting: not on the board and not skipped by you. */
export const openPostings = (feed, onBoard, dismissed) =>
  feed.jobs.filter((j) => j.status === 'pending' && !onBoard?.has(j.key) && !dismissed?.[j.key]);

export const newestPostings = (feed, onBoard, dismissed, limit) =>
  openPostings(feed, onBoard, dismissed).sort(byNewest).slice(0, limit);

/** Placeholder rows shaped like real postings while the feed loads. */
export function SkeletonRows({ count = 4 }) {
  return (
    <ul className="skeleton-list" aria-label="Loading postings">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="skeleton-row">
          <span className="sk sk-title" />
          <span className="sk sk-meta" />
        </li>
      ))}
    </ul>
  );
}

export function PostingRow({ job, isNew, onAdd, onSkip, onRestore, onRemove, onEdit, children }) {
  const phone = usePhone();
  const example = job.source === 'example'; // made-up role (public demo): its link goes nowhere, so none is shown
  // Shortcuts while the row has focus: o/Enter open posting, q queue, a applied, s skip.
  const onKeyDown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    let handled = true;
    if (((k === 'enter' && e.target === e.currentTarget) || k === 'o') && !example) window.open(job.url, '_blank', 'noreferrer');
    else if (k === 'q' && onAdd) onAdd(job, 'ideas');
    else if (k === 'a' && onAdd) onAdd(job, 'applied');
    else if (k === 's' && onSkip) onSkip(job);
    else handled = false;
    if (handled) e.preventDefault();
  };

  return (
    <li className="co-row" data-nav="" tabIndex={0} onKeyDown={onKeyDown}>
      <div className="co-row-main">
        <div className="co-row-title">
          {isNew && <span className="new-chip">New</span>}
          {phone && !example ? (
            <a className="co-link" href={job.url} target="_blank" rel="noreferrer">
              <strong>{job.title}</strong>
            </a>
          ) : (
            <strong>{job.title}</strong>
          )}
          {job.company && <span className="muted"> @ {job.company}</span>}
          {job.source === 'you' && <span className="mine-chip">Added by you</span>}
          {job.source === 'example' && <span className="mine-chip">Example</span>}
        </div>
        <div className="job-meta">
          <FitBadge job={job} />
          <span className="source-label" title={freshnessTitle(job.freshness)}>
            <Icon name="clock" size={14} />
            {job.freshness?.label}
          </span>
          {job.flags.map((f) => (
            <FlagChip key={f.id} flag={f} suffix={f.askRecruiter ? ': ask recruiter first' : ''} />
          ))}
        </div>
        <ScoreBar job={job} />
        {children}
      </div>
      {phone ? (
        <PhoneActions {...{ job, onAdd, onSkip, onRestore, onRemove, onEdit }} />
      ) : (
        <div className="co-row-actions">
          {!example && (
            <a className="link-btn" href={job.url} target="_blank" rel="noreferrer">
              Open
              <Icon name="external" size={14} />
            </a>
          )}
          {onAdd && (
            <>
              <button className="btn" onClick={() => onAdd(job, 'ideas')} title="Add to Queue (q)">
                Add to Queue
              </button>
              <button className="btn btn-quiet" onClick={() => onAdd(job, 'applied')} title="Mark applied (a)">
                Applied
              </button>
            </>
          )}
          {onEdit && job.source === 'you' && (
            <button className="link-btn muted" onClick={() => onEdit(job)} title="Edit, or paste the job description">
              {job.description ? 'Edit' : '+ Description'}
            </button>
          )}
          {onSkip && (
            <button className="link-btn muted" onClick={() => onSkip(job)} title="Hide from Postings (s)">
              Skip
            </button>
          )}
          {onRestore && (
            <button className="btn btn-next" onClick={() => onRestore(job)}>
              Restore
            </button>
          )}
          {onRemove && job.source === 'you' && (
            <button className="link-btn muted" onClick={() => onRemove(job)} title="Delete this posting you added">
              Delete
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** A posting's buttons on phones: Queue (or Restore) and Skip, with the rest in the ⋯ menu. */
function PhoneActions({ job, onAdd, onSkip, onRestore, onRemove, onEdit }) {
  const mine = job.source === 'you';
  return (
    <div className="co-row-actions">
      {onAdd && (
        <button className="btn btn-next" onClick={() => onAdd(job, 'ideas')}>
          <Icon name="plus" size={16} />
          Queue
        </button>
      )}
      {onRestore && (
        <button className="btn btn-next" onClick={() => onRestore(job)}>
          Restore
        </button>
      )}
      {onSkip && (
        <button className="btn btn-quiet" onClick={() => onSkip(job)}>
          Skip
        </button>
      )}
      <details className="more-menu">
        <summary className="icon-btn" aria-label="More actions">
          <Icon name="more" size={20} weight="bold" />
        </summary>
        <div className="more-menu-list" onClick={(e) => e.currentTarget.parentElement.removeAttribute('open')}>
          {job.source !== 'example' && (
            <button onClick={() => window.open(job.url, '_blank', 'noreferrer')}>
              <Icon name="external" size={16} />
              Open posting
            </button>
          )}
          {onAdd && (
            <button onClick={() => onAdd(job, 'applied')}>
              <Icon name="applied" size={16} />
              Mark applied
            </button>
          )}
          {onEdit && mine && (
            <button onClick={() => onEdit(job)}>
              <Icon name="edit" size={16} />
              {job.description ? 'Edit' : 'Add description'}
            </button>
          )}
          {onRemove && mine && (
            <button className="danger" onClick={() => onRemove(job)}>
              <Icon name="trash" size={16} />
              Delete
            </button>
          )}
        </div>
      </details>
    </div>
  );
}

/** Career-ops roles that aren't on the board: waiting for evaluation (pending) or skipped. */
export default function CareerOpsList({
  feed,
  error,
  kind,
  onBoard,
  dismissed,
  onAdd,
  onSkip,
  onRestore,
  onRemove,
  addMine,
  sort,
  onSort,
  onRefresh,
  refreshing,
}) {
  const [editingKey, setEditingKey] = useState(null);
  const editingJob = editingKey && feed?.jobs.find((j) => j.key === editingKey && j.source === 'you');
  const adder =
    kind === 'pending' &&
    addMine &&
    (editingJob ? (
      <AddPosting
        key={editingJob.key}
        editing={editingJob}
        check={addMine.check}
        onSave={addMine.onSave}
        onDone={() => setEditingKey(null)}
      />
    ) : (
      <AddPosting onAdd={addMine.onAdd} check={addMine.check} />
    ));
  if (!feed) {
    return (
      <>
        {adder}
        <div className="page-intro">
        {error ? (
          <p className="muted">
            No career-ops feed found. Run <code>npm run sync</code> in the job-dashboard folder.
          </p>
        ) : (
          <SkeletonRows />
        )}
      </div>
      </>
    );
  }
  const synced = new Date(feed.generatedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  const local = !!feed.local; // public build: no career-ops feed, only postings you add

  if (kind === 'skipped') {
    const rejected = feed.jobs.filter((j) => j.status === 'skipped' && !onBoard?.has(j.key)).sort(byNewest);
    const mine = feed.jobs.filter((j) => j.status === 'pending' && dismissed?.[j.key] && !onBoard?.has(j.key));
    return (
      <section className="co-list">
        <p className="muted page-intro">
          {local ? 'Postings you skipped.' : `Postings you skipped, and hard rejects from career-ops. Synced ${synced}.`}
        </p>
        <h3 className="co-subhead">Skipped by you ({mine.length})</h3>
        {mine.length === 0 ? (
          <p className="empty">Nothing skipped. Use Skip (or s) on Postings to hide roles you don't want.</p>
        ) : (
          <ul>
            {mine.map((j) => (
              <PostingRow key={j.key} job={j} onRestore={onRestore} onRemove={onRemove} />
            ))}
          </ul>
        )}
        {!local && <h3 className="co-subhead">Hard rejects from career-ops ({rejected.length})</h3>}
        {local ? null : rejected.length === 0 ? (
          <p className="empty">None.</p>
        ) : (
          <ul>
            {rejected.map((j) => (
              <PostingRow key={j.key} job={j}>
                {j.hardReject && (
                  <p className="card-notes">
                    Hard reject ({j.hardReject.reason}): <q>{j.hardReject.quote}</q>
                  </p>
                )}
              </PostingRow>
            ))}
          </ul>
        )}
      </section>
    );
  }

  const jobs = openPostings(feed, onBoard, dismissed).sort(sort === 'newest' ? byNewest : byBest);
  const newCount = jobs.filter((j) => isNewJob(feed, j)).length;
  // Links you added get their own section at the top so they don't get lost among the scan results.
  const mine = jobs.filter((j) => j.source === 'you');
  // Public build, empty board: example postings (src/demo.js) scored against the sample candidate.
  const examples = jobs.filter((j) => j.source === 'example');
  const scanned = jobs.filter((j) => j.source !== 'you' && j.source !== 'example');
  const rows = (list) => (
    <ul>
      {list.map((j) => (
        <PostingRow
          key={j.key}
          job={j}
          isNew={isNewJob(feed, j)}
          onAdd={onAdd}
          onSkip={onSkip}
          onEdit={addMine && ((job) => setEditingKey(job.key))}
        >
          {j.rankNote && <p className="card-notes">{j.rankNote}</p>}
        </PostingRow>
      ))}
    </ul>
  );

  return (
    <section className="co-list">
      <p className="muted page-intro">
        Queue a role, mark it applied, or skip it. Scores read the full job description against your CV (click one
        for the breakdown); "est." means no description was available.
        {!local && ` Synced ${synced}`}
        {newCount > 0 && ` · ${newCount} new in the last ${NEW_DAYS} days`}
        {!local && '.'}
      </p>
      <div className="sort-toggle" role="group" aria-label="Sort postings">
        <span className="muted">Sort:</span>
        <span className="pill-switch">
          {[
            ['newest', 'Newest'],
            ['best', 'Best match'],
          ].map(([v, label]) => (
            <button key={v} className="btn btn-quiet" aria-pressed={sort === v} onClick={() => onSort(v)}>
              {label}
            </button>
          ))}
        </span>
        {onRefresh && (
          <button
            className="btn btn-quiet"
            onClick={onRefresh}
            disabled={refreshing}
            title="Load the latest sync now (it also checks by itself every 5 minutes)"
          >
            <Icon name="refresh" size={16} /> {refreshing ? 'Checking…' : 'Refresh'}
          </button>
        )}
        <span className="muted kbd-hint">
          Keys: <kbd>j</kbd>/<kbd>k</kbd> move · <kbd>q</kbd> queue · <kbd>a</kbd> applied · <kbd>s</kbd> skip ·{' '}
          <kbd>o</kbd> open
        </span>
      </div>
      {examples.length > 0 && (
        <>
          <h3 className="co-subhead">Examples ({examples.length})</h3>
          <p className="muted">
            Made-up roles scored against a sample candidate. Tap a score to see why. Add your own and the examples go
            away.
          </p>
          {rows(examples)}
        </>
      )}
      <div className="my-postings">
        <h3 className="co-subhead">Your postings ({mine.length})</h3>
        {adder}
        {mine.length === 0 ? (
          <p className="empty">Links you add yourself show up here, apart from the scan results.</p>
        ) : (
          rows(mine)
        )}
      </div>
      {!local && <h3 className="co-subhead">From career-ops ({scanned.length})</h3>}
      {local ? null : scanned.length === 0 ? (
        <p className="empty">No postings waiting. New ones arrive with the daily scan.</p>
      ) : (
        rows(scanned)
      )}
    </section>
  );
}
