import { useState } from 'react';
import { companyFromUrl, getProfile, isSampleProfile, myPostingFrom } from '../careerOps.js';
import { FitBadge, FlagChip } from './Badges.jsx';
import Icon from './Icon.jsx';

const EMPTY = { url: '', title: '', company: '', location: '', postedAt: '', description: '' };

const validUrl = (v) => {
  try {
    return /^https?:$/.test(new URL(v.trim()).protocol);
  } catch {
    return false;
  }
};

const formFrom = (p) => ({
  url: p.url ?? '',
  title: p.title ?? '',
  company: p.company ?? '',
  location: p.location ?? '',
  postedAt: p.postedAt ?? '',
  description: p.description ?? '',
});

/**
 * "Add a posting": a job link you found yourself. Paste the description to get a JD match score
 * against your CV and profile. Nothing is fetched from the link.
 * `check(posting)` returns an error message when the link is already somewhere, else null.
 * With `editing` (one of your postings) it edits that posting instead; `onDone` closes it.
 */
export default function AddPosting({ onAdd, check, editing, onSave, onDone }) {
  const [open, setOpen] = useState(!!editing);
  const [form, setForm] = useState(editing ? formFrom(editing) : EMPTY);
  const [error, setError] = useState('');

  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setError('');
  };
  const ready = validUrl(form.url) && form.title.trim();
  const preview = ready ? myPostingFrom(form, Date.now(), editing) : null;
  const close = () => {
    setOpen(false);
    setForm(EMPTY);
    setError('');
    onDone?.();
  };

  const submit = (e) => {
    e.preventDefault();
    if (!ready) return setError(validUrl(form.url) ? 'Add the job title.' : 'Paste the full link (https://…).');
    const posting = myPostingFrom(form, Date.now(), editing);
    const problem = check(posting, editing?.key);
    if (problem) return setError(problem);
    if (editing) onSave(editing.key, posting);
    else onAdd(posting);
    close();
  };

  if (!open) {
    return (
      <button className="btn add-posting-toggle" onClick={() => setOpen(true)}>
        <Icon name="plus" size={16} />
        Add a posting
      </button>
    );
  }

  return (
    <form className="add-posting" onSubmit={submit}>
      <h3 className="co-subhead">{editing ? `Edit: ${editing.title}` : 'Add a posting you found'}</h3>
      <div className="add-posting-grid">
        <label className="wide">
          Link
          <input
            type="url"
            value={form.url}
            onChange={set('url')}
            onBlur={() => !form.company && setForm((f) => ({ ...f, company: companyFromUrl(f.url) }))}
            placeholder="https://…"
            autoFocus={!editing}
            required
          />
        </label>
        <label className="wide">
          Job title
          <input value={form.title} onChange={set('title')} placeholder="Firmware Engineering Intern" required />
        </label>
        <label>
          Company
          <input value={form.company} onChange={set('company')} />
        </label>
        <label>
          Location <span className="muted">(optional)</span>
          <input value={form.location} onChange={set('location')} placeholder="Austin, TX or Remote (US)" />
        </label>
        <label>
          Posted on <span className="muted">(optional)</span>
          <input type="date" value={form.postedAt} onChange={set('postedAt')} />
        </label>
        <label className="wide">
          Job description{' '}
          <span className="muted">
            (paste the whole thing: it's scored against your CV, years, level, location, pay and work-auth rules)
          </span>
          <textarea rows={8} value={form.description} onChange={set('description')} autoFocus={!!editing} />
        </label>
      </div>

      {preview && (
        <div className="job-meta add-posting-preview" aria-live="polite">
          <span className="muted">Score:</span>
          <FitBadge job={preview} />
          {preview.description &&
            (preview.flags.length ? (
              preview.flags.map((f) => (
                <FlagChip key={f.id} flag={f} suffix={f.askRecruiter ? ': ask recruiter first' : ''} />
              ))
            ) : (
              <span className="muted">No export-control, sponsorship or years problems found.</span>
            ))}
          {!preview.description && (
            <span className="muted">
              {isSampleProfile()
                ? 'Paste the description to score it against the sample candidate.'
                : getProfile()
                ? 'Paste the description to score it against your CV.'
                : 'Run npm run sync once so the dashboard has your CV to score against.'}
            </span>
          )}
        </div>
      )}
      {error && (
        <p className="add-posting-error" role="alert">
          {error}
        </p>
      )}

      <div className="add-posting-actions">
        <button type="submit" className="btn btn-primary">
          {editing ? 'Save changes' : 'Add to Postings'}
        </button>
        <button type="button" className="btn btn-quiet" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}
