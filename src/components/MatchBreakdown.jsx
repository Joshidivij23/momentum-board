import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon.jsx';
import { isSampleProfile } from '../careerOps.js';

const HAVE = { proven: 'used in your work or projects', listed: 'in your Skills list', related: 'you have a related skill' };

function SkillList({ title, items, empty, cls }) {
  return (
    <div className="mb-skills">
      <h4>
        {title} <span className="muted">({items.length})</span>
      </h4>
      {items.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ul className="mb-chips">
          {items.map((s) => (
            <li
              key={s.label}
              className={`mb-chip ${cls} ${s.have ?? ''}`}
              title={[s.have && HAVE[s.have], s.family && `related: ${s.family}`, s.quote && `“${s.quote}”`].filter(Boolean).join('\n')}
            >
              {s.label}
              {s.required && <span className="mb-req">required</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Why a posting got its JD match score: the four parts, the checks that capped it, and the skills. */
export default function MatchBreakdown({ job, match, onClose }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const { skills } = match;
  // Rendered on <body> so it sits above the posting row it was opened from.
  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="modal match-breakdown" role="dialog" aria-modal="true" aria-label="JD match breakdown">
        <div>
          <h2>
            {match.score}/5 JD match · {match.band.label}
          </h2>
          <p className="muted">
            {job.title}
            {job.company && ` @ ${job.company}`}
          </p>
        </div>

        {match.gates.length > 0 && (
          <div className="mb-gates">
            {match.gates.map((g) => (
              <div key={g.id} className="mb-gate">
                <strong>
                  <Icon name="warn" size={16} weight="fill" /> {g.label} <span className="muted">(caps the score at {g.cap})</span>
                </strong>
                {g.quote && <q>{g.quote}</q>}
              </div>
            ))}
          </div>
        )}

        <div className="mb-dims">
          {match.dims.map((d) => (
            <div key={d.id} className="mb-dim">
              <div className="mb-dim-head">
                <span>
                  {d.label} <span className="muted">· {Math.round(d.weight * 100)}%</span>
                </span>
                <strong>{d.score}</strong>
              </div>
              <div className="mb-bar" aria-hidden="true">
                <span style={{ width: `${(d.score / 5) * 100}%` }} />
              </div>
              <p className="muted mb-note">{d.note}</p>
            </div>
          ))}
        </div>

        {match.warnings.length > 0 && (
          <div className="mb-warnings">
            {match.warnings.map((w) => (
              <div key={w.id} className="mb-warning">
                <strong>
                  <Icon name="warn" size={16} /> {w.label}
                </strong>
                {w.quote && <q>{w.quote}</q>}
              </div>
            ))}
          </div>
        )}

        <SkillList title="You have" items={skills.matched} cls="have" empty="None of the skills they name are in your CV." />
        <SkillList title="Close (related skill)" items={skills.related} cls="near" empty="None." />
        <SkillList title="Missing" items={skills.missing} cls="miss" empty="Nothing they ask for is missing." />

        <p className="muted mb-foot">
          {job.scoreKind === 'pre-screen' &&
            job.score != null &&
            `career-ops' quick pre-screen rank was ${job.score}/5 (from the title and a short snippet); this score reads the full description. `}
          {match.thin && 'The description is short, so this score is less certain. '}
          {isSampleProfile()
            ? 'Rule-based match against a made-up sample candidate (embedded C, STM32, FreeRTOS), not an AI evaluation. On your own PC it scores against your CV instead.'
            : `Rule-based match against your career-ops CV and profile, not an AI evaluation. For a role you are serious
          about, run it through career-ops: its score replaces this one after the next sync.`}
        </p>

        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
