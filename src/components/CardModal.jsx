import { useEffect, useState } from 'react';
import { COLUMNS, TYPES } from '../lib.js';
import { formatDay } from '../careerOps.js';
import Icon from './Icon.jsx';

/** `onDone` (existing cards only): "Mark done", shown on phones as a non-swipe way to finish a card. */
export default function CardModal({ card, defaultColumn, onSave, onDone, onClose }) {
  const [form, setForm] = useState(
    () => card ?? { title: '', notes: '', type: 'job', column: defaultColumn, dueDate: '' }
  );
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = (e) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    onSave({ ...form, title: form.title.trim(), notes: form.notes.trim() });
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={submit} role="dialog" aria-modal="true" aria-label={card ? 'Edit card' : 'New card'}>
        <h2>{card ? 'Edit card' : 'New card'}</h2>

        <label>
          Title
          <input autoFocus value={form.title} onChange={set('title')} placeholder="e.g. Apply to Stripe" />
        </label>

        <label>
          Notes
          <textarea rows={3} value={form.notes} onChange={set('notes')} placeholder="Optional details" />
        </label>

        <div className="modal-row">
          <label>
            Type
            <select value={form.type} onChange={set('type')}>
              {Object.entries(TYPES).map(([id, t]) => (
                <option key={id} value={id}>
                  {t.icon} {t.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Column
            <select value={form.column} onChange={set('column')}>
              {COLUMNS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Date
            <input type="date" value={form.dueDate} onChange={set('dueDate')} />
          </label>
        </div>

        {card && (card.url || card.skills?.length || card.sourceLabel || card.appliedAt || card.score != null) && (
          <div className="card-details">
            {card.url && (
              <a className="link-btn" href={card.url} target="_blank" rel="noreferrer">
                Open posting
                <Icon name="external" size={14} />
              </a>
            )}
            {card.score != null && <span className="score-badge">{card.score}</span>}
            {card.sourceLabel && <span className="source-label">{card.sourceLabel}</span>}
            {card.appliedAt && <span className="source-label">Applied {formatDay(card.appliedAt)}</span>}
            {card.skills?.length > 0 && (
              <div className="skill-chips">
                {card.skills.map((s) => (
                  <span key={s} className="skill-chip">
                    {s}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="modal-actions">
          {onDone && (
            <button type="button" className="btn modal-done" onClick={onDone}>
              <Icon name="check" size={16} />
              Mark done
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={!form.title.trim()}>
            {card ? 'Save' : 'Add card'}
          </button>
        </div>
      </form>
    </div>
  );
}
