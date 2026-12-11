import { useState } from 'react';
import { fitOf, isBlocker } from '../careerOps.js';
import { TYPES } from '../lib.js';
import MatchBreakdown from './MatchBreakdown.jsx';
import Icon from './Icon.jsx';

/**
 * The best score we have for a role: career-ops' own, the JD match from a description you pasted
 * (click it for the breakdown), or a clearly marked title estimate.
 */
export function FitBadge({ job }) {
  const fit = fitOf(job);
  const [open, setOpen] = useState(false);
  if (fit.kind === 'jd') {
    const { match } = fit;
    return (
      <>
        <button
          type="button"
          className={`score-badge jd tone-${match.band.tone}`}
          onClick={(e) => {
            e.stopPropagation();
            setOpen(true);
          }}
          title={`JD match: your CV and profile against the full job description${match.thin ? ' (short description, so less certain)' : ''}. Click for the breakdown.`}
          aria-label={`JD match ${fit.score} out of 5, ${match.band.label}. Show breakdown`}
        >
          <span className="score-num">{fit.score}</span>
          <span className="score-of">/5</span>
          <span className="score-band">{match.band.label}</span>
          {match.thin && <span className="score-thin">thin JD</span>}
        </button>
        {open && <MatchBreakdown job={job} match={match} onClose={() => setOpen(false)} />}
      </>
    );
  }
  if (fit.est) {
    return (
      <span
        className="score-badge est"
        title="Estimated from the job title only: no job description available yet (paste one with Edit on your own postings)."
      >
        ~{fit.score}/5 <span className="score-band">est.</span>
      </span>
    );
  }
  return (
    <span
      className="score-badge"
      title={job.scoreKind === 'pre-screen' ? 'career-ops pre-screen rank' : 'career-ops evaluation score'}
    >
      <span className="score-num">{fit.score}</span>
      <span className="score-of">/5</span>
    </span>
  );
}

const TYPE_ICONS = { job: 'apply', project: 'project', call: 'call', other: 'other' };

/** What kind of card it is: a pastel chip with an icon and a word (never colour alone). */
export function TypeChip({ type }) {
  const id = TYPES[type] ? type : 'other';
  return (
    <span className={`type-chip type-${id}`}>
      <Icon name={TYPE_ICONS[id]} size={14} />
      {TYPES[id].label}
    </span>
  );
}

/** The score as a thin bar under the badge that gives the number; dashed and grey when it's only an estimate. */
export function ScoreBar({ job, score, max = 5 }) {
  const fit = job ? fitOf(job) : { score, est: false };
  const pct = Math.max(0, Math.min(100, (Number(fit.score) / max) * 100)) || 0;
  return (
    <span className={`score-bar ${fit.est ? 'est' : ''}`} aria-hidden="true">
      <span style={{ width: `${pct}%` }} />
    </span>
  );
}

/** Red only for real blockers (export control, no sponsorship, 5+ yrs); neutral otherwise. */
export function FlagChip({ flag, suffix = '' }) {
  return (
    <span className={`status-badge ${isBlocker(flag) ? 'blocker' : 'warn'}`} title={flag.quote}>
      <Icon name="warn" size={14} />
      {flag.label}
      {suffix}
    </span>
  );
}
