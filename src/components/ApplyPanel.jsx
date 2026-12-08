import { useEffect, useState } from 'react';
import { formatDay, freshnessTitle } from '../careerOps.js';
import { FitBadge, FlagChip } from './Badges.jsx';
import Icon from './Icon.jsx';

/**
 * Assisted apply: links and copy buttons only. Nothing here submits, fills or sends anything.
 */
export default function ApplyPanel({ card, answers, onMarkApplied, onClearApplied, onEdit, onClose }) {
  const co = card.co ?? {};
  const [showAnswers, setShowAnswers] = useState(false);
  const [copied, setCopied] = useState(null);
  const askFirst = (co.flags ?? []).filter((f) => f.askRecruiter);
  const otherFlags = (co.flags ?? []).filter((f) => !f.askRecruiter);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const copy = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied((c) => (c === id ? null : c)), 1500);
    } catch {
      window.prompt('Copy manually:', text);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal apply-panel" role="dialog" aria-modal="true" aria-label="Assisted apply">
        <div>
          <h2>{co.title ?? card.title}</h2>
          <p className="muted">
            {co.company}
            {co.decision && <> · {co.decision}</>}
            {co.comp && <> · {co.comp}</>}
          </p>
        </div>

        <div className="job-meta">
          <FitBadge job={co} />
          {co.freshness && (
            <span className="source-label" title={freshnessTitle(co.freshness)}>
              <Icon name="clock" size={14} />
              {co.freshness.label}
              {co.freshness.band && co.freshness.band !== 'U' ? ` · ${co.freshness.band}` : ''}
            </span>
          )}
          {otherFlags.map((f) => (
            <FlagChip key={f.id} flag={f} />
          ))}
          {co.status === 'skipped' && <span className="status-badge blocker">Hard reject</span>}
        </div>

        {askFirst.length > 0 && (
          <div className="co-warnings">
            {askFirst.map((f) => (
              <div key={f.id} className="co-warning">
                <FlagChip flag={f} suffix=": ask recruiter first" />
                <q>{f.quote}</q>
              </div>
            ))}
          </div>
        )}

        {co.verdict && <p className="co-verdict">{co.verdict}</p>}
        {co.rankNote && !co.verdict && <p className="co-verdict">{co.rankNote}</p>}
        {card.notes && <p className="card-notes">{card.notes}</p>}
        {co.nextAction && <p className="muted co-verdict">Next: {co.nextAction}</p>}

        <div className="co-actions">
          <a className="btn" href={card.url} target="_blank" rel="noreferrer">
            Open posting
            <Icon name="external" size={16} />
          </a>
          {co.cvFile ? (
            <a className="btn" href={`/${co.cvFile}`} target="_blank" rel="noreferrer">
              Open tailored CV (PDF)
            </a>
          ) : (
            <button className="btn" disabled title="career-ops has not generated a tailored CV for this role yet">
              No tailored CV yet
            </button>
          )}
          {co.reportPath ? (
            <a className="btn" href={`/${co.reportPath}`} target="_blank" rel="noreferrer">
              Open evaluation report
            </a>
          ) : (
            <button className="btn" disabled>
              No report
            </button>
          )}
          <button className="btn" disabled={!co.coverLetter} onClick={() => copy('cover', co.coverLetter)}>
            <Icon name={copied === 'cover' ? 'check' : 'copy'} size={16} />
            {copied === 'cover' ? 'Copied' : 'Copy cover-letter draft'}
          </button>
        </div>

        <div className="co-drawer">
          <button className="link-btn" onClick={() => setShowAnswers((s) => !s)}>
            <Icon name={showAnswers ? 'caret-down' : 'caret-right'} size={14} />
            Answer bank
          </button>
          {showAnswers &&
            (!answers?.found ? (
              <p className="muted">Answer bank not found</p>
            ) : (
              <div className="co-answers">
                <p className="muted">Copy only. Paste each answer manually and match the form's exact wording.</p>
                {answers.sections.map((s) => (
                  <section key={s.title}>
                    <h3>{s.title}</h3>
                    {s.items.map((item, i) => {
                      const id = `${s.title}-${i}`;
                      return (
                        <div key={id} className="co-answer">
                          <div>
                            {item.q && <span className="co-q">{item.q}</span>}
                            <span>{item.a}</span>
                            {item.sensitive && <span className="status-badge warn">paste manually</span>}
                          </div>
                          <button className="icon-btn" title="Copy answer" aria-label="Copy answer" onClick={() => copy(id, item.a)}>
                            <Icon name={copied === id ? 'check' : 'copy'} size={16} />
                          </button>
                        </div>
                      );
                    })}
                  </section>
                ))}
              </div>
            ))}
        </div>

        <div className="modal-actions">
          {card.appliedAt ? (
            <>
              <span className="muted co-applied">
                Applied {formatDay(card.appliedAt)} (dashboard only). Update the career-ops tracker yourself.
              </span>
              <button className="btn" onClick={onClearApplied}>
                Clear
              </button>
            </>
          ) : (
            <button className="btn btn-primary" onClick={onMarkApplied}>
              Mark applied
            </button>
          )}
          <button className="btn btn-quiet" onClick={onEdit}>
            <Icon name="edit" size={16} />
            Edit card
          </button>
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
