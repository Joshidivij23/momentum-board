import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEADLINE_TYPES,
  HOME_ZONE,
  LINE_FORMAT,
  STATUSES,
  STATUS_LABEL,
  WEEKDAYS,
  ZONES,
  addDays,
  blankRow,
  buildIcs,
  cardOccurrences,
  dateIn,
  deadlineToRow,
  downloadFile,
  findDuplicates,
  formatWhen,
  occDay,
  occurrences,
  parseImport,
  parsePasted,
  rowProblem,
  rowToDeadline,
  shortDate,
  softCountdown,
  weekdayOf,
  zoneShort,
} from '../deadlines.js';
import { readLocal, writeLocal } from '../storage.js';
import { uid } from '../lib.js';
import Icon from './Icon.jsx';
import PhotoImport, { SampleNote } from './PhotoImport.jsx';

const REVIEW_KEY = 'momentum-board/deadline-review'; // rows waiting for review, kept on this device only
const TYPE_LABEL = { assignment: 'Assignment', forum: 'Forum', exam: 'Exam', errand: 'Errand', other: 'Other' };

const PASTE_EXAMPLE = `EX 101:
- HW 5 due Sun 11:59pm ET
- forum reply every Tue 11:59 PM
- Final exam Dec 11 9am
Personal:
- Pay rent 12/1`;

const IMPORT_EXAMPLE = `HW 5 | EX 101 | Nov 23 11:59 PM | ET | upload as PDF
Forum post | EX 202 | every Sunday 11:59 PM | CT |`;

/* ---------- shared editor fields (review rows and in-place edits) ---------- */

function RowFields({ row, onChange, courses, idPrefix }) {
  const set = (k) => (e) => onChange({ [k]: e.target.value });
  const weekly = row.recurrence?.freq === 'weekly';
  return (
    <div className="dl-fields">
      <label className="dl-f-title">
        <span>Title</span>
        <input value={row.title} onChange={set('title')} placeholder="What's due" />
      </label>
      <label className="dl-f-course">
        <span>Course / category</span>
        <input value={row.course} onChange={set('course')} list={`${idPrefix}-courses`} placeholder="e.g. EX 101" />
        <datalist id={`${idPrefix}-courses`}>
          {courses.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </label>
      <label className="dl-f-date">
        <span>Due date</span>
        <input type="date" value={row.date} onChange={(e) => onChange({ date: e.target.value, reviewed: true })} />
      </label>
      <label className="dl-f-time">
        <span>Time (blank = all day)</span>
        <input type="time" value={row.time} onChange={(e) => onChange({ time: e.target.value, reviewed: true })} />
      </label>
      <label className="dl-f-zone">
        <span>Zone</span>
        <select value={row.zone} onChange={(e) => onChange({ zone: e.target.value, reviewed: true })}>
          {!ZONES.some((z) => z.id === row.zone) && <option value={row.zone}>{row.zone}</option>}
          {ZONES.map((z) => (
            <option key={z.id} value={z.id}>
              {z.label}
            </option>
          ))}
        </select>
      </label>
      <label className="dl-f-type">
        <span>Type</span>
        <select value={row.type} onChange={set('type')}>
          {DEADLINE_TYPES.map((t) => (
            <option key={t} value={t}>
              {TYPE_LABEL[t]}
            </option>
          ))}
        </select>
      </label>
      <label className="dl-f-notes">
        <span>Notes</span>
        <input value={row.notes} onChange={set('notes')} placeholder="Optional" />
      </label>
      <div className="dl-f-repeat">
        <label className="dl-check">
          <input
            type="checkbox"
            checked={weekly}
            onChange={(e) =>
              onChange({
                recurrence: e.target.checked
                  ? { freq: 'weekly', weekday: row.date ? weekdayOf(row.date) : null, until: '' }
                  : { freq: 'none' },
              })
            }
          />
          <span>
            Repeats weekly{weekly && row.date ? ` (every ${WEEKDAYS[weekdayOf(row.date)]})` : ''}
          </span>
        </label>
        {weekly && (
          <label className="dl-until">
            <span>until</span>
            <input
              type="date"
              value={row.recurrence.until ?? ''}
              onChange={(e) => onChange({ recurrence: { ...row.recurrence, until: e.target.value } })}
            />
          </label>
        )}
      </div>
    </div>
  );
}

/* ---------- review table ---------- */

function ReviewTable({ rows, setRows, dups, courses, onSave, onDiscard }) {
  const update = (rowId, patch) => setRows((rs) => rs.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  const remove = (rowId) => setRows((rs) => rs.filter((r) => r.rowId !== rowId));
  const ready = rows.filter((r) => r.selected && !rowProblem(r));
  const flagged = rows.filter((r) => r.flags.length && !r.reviewed).length;

  return (
    <section className="dl-panel dl-review" aria-label="Review before saving">
      <div className="dl-head">
        <h3>Review before saving</h3>
        <span className="muted">
          {rows.length} item{rows.length === 1 ? '' : 's'}
          {flagged ? ` · ${flagged} to check` : ''}
        </span>
      </div>
      <p className="muted dl-help">
        Nothing is saved until you press <strong>Add selected</strong>. Items marked <em>check</em> had something
        guessed or missing; fix it or press <em>Looks right</em>. Rows stay here (on this device) until you add or
        remove them.
      </p>
      <ol className="dl-review-list">
        {rows.map((r) => {
          const problem = rowProblem(r);
          const dup = dups.get(r.rowId);
          const needsCheck = r.flags.length > 0 && !r.reviewed;
          return (
            <li key={r.rowId} className={`dl-review-row ${r.selected ? 'is-selected' : ''} ${needsCheck ? 'needs-check' : ''}`}>
              <div className="dl-review-top">
                <label className="dl-check dl-select">
                  <input
                    type="checkbox"
                    checked={!!r.selected && !problem}
                    disabled={!!problem}
                    onChange={(e) => update(r.rowId, { selected: e.target.checked, reviewed: r.reviewed || e.target.checked })}
                  />
                  <span className="sr-only">Add this one</span>
                </label>
                <div className="dl-review-status">
                  {problem ? (
                    <span className="dl-tag dl-tag-check">Needs review: {problem}</span>
                  ) : needsCheck ? (
                    <span className="dl-tag dl-tag-check">Needs review</span>
                  ) : (
                    <span className="dl-tag dl-tag-ok">
                      <Icon name="check" size={12} /> Ready
                    </span>
                  )}
                  {dup && <span className="dl-tag dl-tag-dup">Possible duplicate: {dup}</span>}
                  <span className="dl-tag">from {r.source}</span>
                </div>
                <button className="icon-btn" aria-label="Remove this row" title="Remove this row" onClick={() => remove(r.rowId)}>
                  <Icon name="close" size={16} />
                </button>
              </div>
              {needsCheck && (
                <div className="dl-flags">
                  <ul>
                    {r.flags.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                  {!problem && (
                    <button className="btn btn-quiet" onClick={() => update(r.rowId, { reviewed: true, selected: true })}>
                      <Icon name="check" size={14} /> Looks right
                    </button>
                  )}
                </div>
              )}
              {r.hints.length > 0 && <p className="dl-hints muted">{r.hints.join(' · ')}</p>}
              <RowFields row={r} courses={courses} idPrefix={r.rowId} onChange={(p) => update(r.rowId, p)} />
              {r.raw && <p className="dl-raw muted">Read from: “{r.raw}”</p>}
            </li>
          );
        })}
      </ol>
      <div className="dl-review-foot">
        <button className="btn btn-primary" disabled={!ready.length} onClick={() => onSave(ready)}>
          <Icon name="plus" size={16} /> Add selected ({ready.length})
        </button>
        <button className="btn btn-quiet" onClick={() => setRows((rs) => [...rs, blankRow()])}>
          Add a blank row
        </button>
        <button className="btn btn-quiet" onClick={onDiscard}>
          Clear the review list
        </button>
      </div>
    </section>
  );
}

/* ---------- input methods ---------- */

function AddPanel({ onRows, onBackup, onRestoreFile, photo, setPhoto }) {
  const [tab, setTab] = useState(null); // 'photo' | 'paste' | 'import' | null
  const [paste, setPaste] = useState('');
  const [imp, setImp] = useState('');
  const [msg, setMsg] = useState('');
  const fileRef = useRef(null);

  const read = (rows, what) => {
    if (!rows.length) {
      setMsg(`Nothing found in that ${what}.`);
      return;
    }
    onRows(rows);
    setMsg('');
    setPaste('');
    setImp('');
    setTab(null);
  };

  return (
    <section className="dl-panel dl-add" aria-label="Add deadlines">
      <div className="dl-add-buttons" role="group" aria-label="Ways to add">
        <button className="btn" aria-pressed={tab === 'photo'} onClick={() => setTab(tab === 'photo' ? null : 'photo')}>
          <Icon name="camera" size={16} /> From a photo
        </button>
        <button className="btn" aria-pressed={tab === 'paste'} onClick={() => setTab(tab === 'paste' ? null : 'paste')}>
          <Icon name="paste" size={16} /> Paste messy text
        </button>
        <button className="btn" aria-pressed={tab === 'import'} onClick={() => setTab(tab === 'import' ? null : 'import')}>
          <Icon name="upload" size={16} /> Import lines or JSON
        </button>
        <button className="btn btn-quiet" onClick={() => onRows([blankRow()])}>
          <Icon name="edit" size={16} /> Type one in
        </button>
      </div>

      {tab === 'photo' && (
        <PhotoImport
          photo={photo}
          setPhoto={setPhoto}
          onRows={(rows) => {
            onRows(rows);
            setTab(null);
          }}
        />
      )}

      {tab === 'paste' && (
        <div className="dl-input">
          <label htmlFor="dl-paste">Paste anything: notes, a syllabus list, an email. One deadline per line.</label>
          <textarea
            id="dl-paste"
            rows={7}
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            placeholder={PASTE_EXAMPLE}
          />
          <p className="muted dl-help">
            Read on this device only, no internet. Lines ending in “:” become the course for the lines under them.
            Anything unclear is marked <em>needs review</em>; dates are never made up.
          </p>
          <div className="dl-input-foot">
            <button className="btn btn-primary" disabled={!paste.trim()} onClick={() => read(parsePasted(paste), 'text')}>
              Read it
            </button>
            <button className="btn btn-quiet" onClick={() => setPaste(PASTE_EXAMPLE)}>
              Try the example
            </button>
          </div>
        </div>
      )}

      {tab === 'import' && (
        <div className="dl-input">
          <label htmlFor="dl-import">
            One per line as <code>{LINE_FORMAT}</code>, or JSON (e.g. what Claude chat gives you).
          </label>
          <textarea
            id="dl-import"
            rows={7}
            value={imp}
            onChange={(e) => setImp(e.target.value)}
            placeholder={IMPORT_EXAMPLE}
          />
          <div className="dl-input-foot">
            <button
              className="btn btn-primary"
              disabled={!imp.trim()}
              onClick={() => {
                const r = parseImport(imp);
                if (r.error) setMsg(r.error);
                else read(r.rows, 'import');
              }}
            >
              Import to review
            </button>
            <button className="btn btn-quiet" onClick={() => setImp(IMPORT_EXAMPLE)}>
              Try the example
            </button>
          </div>
        </div>
      )}

      {msg && (
        <p className="dl-msg" role="status">
          {msg}
        </p>
      )}

      <div className="dl-backup">
        <span className="muted">Backup:</span>
        <button className="link-btn" onClick={onBackup}>
          <Icon name="download" size={14} /> Download (.json)
        </button>
        <button className="link-btn" onClick={() => fileRef.current?.click()}>
          <Icon name="upload" size={14} /> Restore from a file
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            const r = parseImport(await file.text());
            if (r.error || r.format !== 'json') setMsg(r.error ?? 'That file is not a deadlines backup (.json).');
            else onRestoreFile(r.rows);
          }}
        />
      </div>
    </section>
  );
}

/* ---------- lists ---------- */

const SOON_MS = 2 * 864e5;

function OccRow({ o, now, onDone, onUndone, onEdit, onOpenCard, onSkip, gentle }) {
  const dl = o.deadline;
  const weekly = dl.recurrence?.freq === 'weekly';
  const isCard = !!o.card;
  const soon = !o.done && !o.overdue && o.at - now < SOON_MS;
  return (
    <li className={`dl-row ${o.done ? 'is-done' : ''} ${o.overdue ? 'is-overdue' : ''}`}>
      {isCard ? (
        <span className="dl-done-btn is-card" title="Board card: mark it done on the board">
          <Icon name="board" size={18} />
        </span>
      ) : (
        <button
          className="dl-done-btn"
          aria-pressed={o.done}
          aria-label={o.done ? `Mark "${dl.title}" not done` : `Mark "${dl.title}" done`}
          onClick={() => (o.done ? onUndone(o) : onDone(o))}
        >
          <Icon name={o.done ? 'today' : 'circle'} size={20} weight={o.done ? 'fill' : 'regular'} />
        </button>
      )}
      <div className="dl-row-main">
        <button className="dl-row-title" onClick={() => (isCard ? onOpenCard(o.card) : onEdit(dl.id))}>
          {dl.title}
        </button>
        <div className="dl-row-meta">
          {dl.course && <span className="dl-course">{dl.course}</span>}
          <span>{formatWhen(o)}</span>
          {weekly && (
            <span className="dl-repeat" title={`Every ${WEEKDAYS[dl.recurrence.weekday]}`}>
              <Icon name="repeat" size={12} /> weekly
            </span>
          )}
          {!isCard && dl.type !== 'other' && <span>{TYPE_LABEL[dl.type]}</span>}
          {dl.status === 'doing' && !o.done && <span className="dl-doing">doing</span>}
        </div>
      </div>
      <span className={`dl-when ${soon ? 'is-soon' : ''}`}>{softCountdown(o, now)}</span>
      {gentle && !isCard && (
        <div className="dl-gentle">
          <span className="muted">Reschedule or done?</span>
          <button className="btn btn-quiet" onClick={() => onDone(o)}>
            Done
          </button>
          {weekly ? (
            <button className="btn btn-quiet" onClick={() => onSkip(o)}>
              Skip this one
            </button>
          ) : (
            <button className="btn btn-quiet" onClick={() => onEdit(dl.id)}>
              Reschedule
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function EditInPlace({ deadline, courses, onSave, onCancel, onDelete }) {
  const [row, setRow] = useState(() => deadlineToRow(deadline));
  const problem = rowProblem(row);
  return (
    <section className="dl-panel dl-edit" aria-label={`Edit ${deadline.title}`}>
      <div className="dl-head">
        <h3>Edit deadline</h3>
        <button className="icon-btn" aria-label="Close" onClick={onCancel}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <RowFields row={row} courses={courses} idPrefix={`edit-${deadline.id}`} onChange={(p) => setRow((r) => ({ ...r, ...p }))} />
      <label className="dl-f-status">
        <span>Status</span>
        <select value={row.status} onChange={(e) => setRow((r) => ({ ...r, status: e.target.value }))}>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      </label>
      <div className="dl-review-foot">
        <button className="btn btn-primary" disabled={!!problem} onClick={() => onSave(row)}>
          Save
        </button>
        <button className="btn btn-quiet" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn btn-quiet danger" onClick={onDelete}>
          <Icon name="trash" size={16} /> Delete
        </button>
        {problem && <span className="muted">This {problem}.</span>}
      </div>
    </section>
  );
}

/* ---------- page ---------- */

export default function DeadlinePlanner({ deadlines, cards, now, onAdd, onUpdate, onDelete, onOpenCard, showToast }) {
  const [rows, setRowsRaw] = useState(() => {
    const saved = readLocal(REVIEW_KEY);
    return Array.isArray(saved) ? saved : [];
  });
  const setRows = (u) => setRowsRaw((rs) => (typeof u === 'function' ? u(rs) : u));
  useEffect(() => {
    writeLocal(REVIEW_KEY, rows);
  }, [rows]);

  // The photo being reviewed: in memory only (an object URL), never saved or sent.
  const [photo, setPhotoRaw] = useState(null);
  const setPhoto = (p) =>
    setPhotoRaw((old) => {
      if (old?.url && old.url !== p?.url) URL.revokeObjectURL(old.url);
      return p;
    });
  useEffect(() => () => photo?.url && URL.revokeObjectURL(photo.url), []); // eslint-disable-line react-hooks/exhaustive-deps

  const [editingId, setEditingId] = useState(null);
  const [filters, setFilters] = useState({ course: '', type: '', status: 'open' });
  const [picked, setPicked] = useState(() => new Set());
  const editRef = useRef(null);
  const reviewRef = useRef(null);

  const courses = useMemo(
    () => [...new Set(deadlines.map((d) => d.course).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [deadlines]
  );
  const dups = useMemo(() => findDuplicates(rows, deadlines, cards), [rows, deadlines, cards]);

  const today = dateIn(now, HOME_ZONE);
  const occ = useMemo(() => occurrences(deadlines, { now, days: 8 }), [deadlines, now]);
  const cardOcc = useMemo(() => cardOccurrences(cards, now).filter((o) => o.date <= addDays(today, 7)), [cards, now, today]);
  const all = [...occ, ...cardOcc].sort((a, b) => a.at - b.at);
  const overdue = all.filter((o) => o.overdue && !o.card);
  const todayList = all.filter((o) => !o.overdue && occDay(o) === today);
  const weekList = all.filter((o) => !o.overdue && occDay(o) > today && occDay(o) <= addDays(today, 7));
  const overdueCards = cardOcc.filter((o) => o.overdue);

  const addRows = (newRows) => {
    const withDefaults = newRows.map((r) => ({ ...r, selected: false }));
    setRows((rs) => {
      const next = [...rs, ...withDefaults];
      const d = findDuplicates(next, deadlines, cards);
      // Pre-select only clean rows: a date, a title, nothing guessed, not a duplicate.
      return next.map((r) => (withDefaults.includes(r) ? { ...r, selected: !rowProblem(r) && !r.flags.length && !d.get(r.rowId) } : r));
    });
    setTimeout(() => reviewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const saveRows = (ready) => {
    const at = Date.now();
    const records = ready.map((r) => rowToDeadline(r, { now: at, id: uid() }));
    onAdd(records);
    const done = new Set(ready.map((r) => r.rowId));
    const left = rows.filter((r) => !done.has(r.rowId)).length;
    setRows((rs) => rs.filter((r) => !done.has(r.rowId)));
    showToast(`Added ${records.length} deadline${records.length === 1 ? '' : 's'}${left ? `. ${left} still waiting for review.` : '.'}`);
  };

  const markDone = (o) => {
    const dl = o.deadline;
    if (dl.recurrence?.freq === 'weekly') onUpdate(dl.id, (d) => ({ ...d, doneDates: [...new Set([...(d.doneDates ?? []), o.date])] }));
    else onUpdate(dl.id, (d) => ({ ...d, status: 'done' }));
  };
  const markUndone = (o) => {
    const dl = o.deadline;
    if (dl.recurrence?.freq === 'weekly') onUpdate(dl.id, (d) => ({ ...d, doneDates: (d.doneDates ?? []).filter((x) => x !== o.date) }));
    else onUpdate(dl.id, (d) => ({ ...d, status: 'todo' }));
  };

  const openEdit = (id) => {
    setEditingId(id);
    setTimeout(() => editRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  };
  const editing = editingId && deadlines.find((d) => d.id === editingId);

  /* full list: one row per deadline, next open occurrence first */
  const nextOf = useMemo(() => {
    const m = new Map();
    for (const o of occurrences(deadlines, { now, days: 400, lookbackDays: 7, includeDone: false })) if (!m.has(o.id)) m.set(o.id, o);
    return m;
  }, [deadlines, now]);
  const listed = deadlines
    .filter((d) => !filters.course || d.course === filters.course)
    .filter((d) => !filters.type || d.type === filters.type)
    .filter((d) => (filters.status === 'open' ? d.status !== 'done' : !filters.status || d.status === filters.status))
    .map((d) => nextOf.get(d.id) ?? { key: d.id, id: d.id, deadline: d, date: d.dueDate, at: Date.parse(d.dueAt), done: d.status === 'done', overdue: false, ended: true })
    .sort((a, b) => a.at - b.at);

  const exportIcs = (list, label) => {
    if (!list.length) return;
    downloadFile(`deadlines-${today}.ics`, buildIcs(list, Date.now()), 'text/calendar;charset=utf-8');
    showToast(`Saved ${label} as an .ics file. Open it on your phone to add to your calendar.`);
  };
  const backup = () => {
    const body = { kind: 'momentum-deadlines-backup', version: 1, exportedAt: new Date().toISOString(), deadlines };
    downloadFile(`deadlines-backup-${today}.json`, JSON.stringify(body, null, 2), 'application/json');
    showToast(`Backup saved: ${deadlines.length} deadline${deadlines.length === 1 ? '' : 's'}.`);
  };

  const section = (title, list, empty, gentle) => (
    <section className="dl-panel" aria-label={title}>
      <div className="dl-head">
        <h3>{title}</h3>
        {list.length > 0 && <span className="muted">{list.filter((o) => !o.done).length} open</span>}
      </div>
      {list.length === 0 ? (
        <p className="dl-empty muted">{empty}</p>
      ) : (
        <ul className="dl-list">
          {list.map((o) => (
            <OccRow
              key={o.key}
              o={o}
              now={now}
              gentle={gentle}
              onDone={markDone}
              onUndone={markUndone}
              onSkip={markDone}
              onEdit={openEdit}
              onOpenCard={onOpenCard}
            />
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <div className="dl">
      <AddPanel photo={photo} setPhoto={setPhoto} onRows={addRows} onBackup={backup} onRestoreFile={(r) => addRows(r.map((x) => ({ ...x, source: x.source ?? 'imported' })))} />

      {rows.length > 0 && (
        <div ref={reviewRef} className={photo && rows.some((r) => r.source === 'image') ? 'dl-review-wrap with-photo' : 'dl-review-wrap'}>
          {photo && rows.some((r) => r.source === 'image') && (
            <details className="dl-photo-ref" open>
              <summary>Your photo, to compare</summary>
              {photo.sample ? <SampleNote /> : <img src={photo.url} alt="Your notes" />}
            </details>
          )}
          <ReviewTable
            rows={rows}
            setRows={setRows}
            dups={dups}
            courses={courses}
            onSave={saveRows}
            onDiscard={() => {
              const kept = rows;
              setRows([]);
              showToast('Review list cleared', { label: 'Undo', run: () => setRows(kept) });
            }}
          />
        </div>
      )}

      {editing && (
        <div ref={editRef}>
          <EditInPlace
            key={editing.id}
            deadline={editing}
            courses={courses}
            onCancel={() => setEditingId(null)}
            onSave={(row) => {
              const next = rowToDeadline(row, { id: editing.id });
              onUpdate(editing.id, (d) => ({ ...d, ...next, id: d.id, createdAt: d.createdAt }));
              setEditingId(null);
              showToast(`Saved: ${next.title}`);
            }}
            onDelete={() => {
              setEditingId(null);
              onDelete(editing.id);
            }}
          />
        </div>
      )}

      {overdue.length > 0 && section('Missed: no stress', overdue, '', true)}
      {section('Today', todayList, 'Nothing due today.')}
      {section('Next 7 days', weekList, 'Nothing in the next 7 days.')}
      {overdueCards.length > 0 && (
        <p className="muted dl-help">
          {overdueCards.length} board card{overdueCards.length === 1 ? ' has' : 's have'} a date that has passed; see the
          Deadlines column below.
        </p>
      )}

      <section className="dl-panel" aria-label="All deadlines">
        <div className="dl-head">
          <h3>All deadlines</h3>
          <span className="muted">{deadlines.length} saved</span>
        </div>
        <div className="dl-filters">
          <label>
            <span>Course</span>
            <select value={filters.course} onChange={(e) => setFilters((f) => ({ ...f, course: e.target.value }))}>
              <option value="">All</option>
              {courses.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Type</span>
            <select value={filters.type} onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value }))}>
              <option value="">All</option>
              {DEADLINE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Status</span>
            <select value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
              <option value="open">Not done</option>
              <option value="">All</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
        </div>
        {listed.length === 0 ? (
          <p className="dl-empty muted">
            {deadlines.length ? 'Nothing matches these filters.' : 'No deadlines saved yet. Paste or import some above.'}
          </p>
        ) : (
          <ul className="dl-list dl-all">
            {listed.map((o) => {
              const dl = o.deadline;
              return (
                <li key={dl.id} className={`dl-row ${dl.status === 'done' ? 'is-done' : ''}`}>
                  <label className="dl-check dl-pick">
                    <input
                      type="checkbox"
                      checked={picked.has(dl.id)}
                      onChange={(e) =>
                        setPicked((p) => {
                          const n = new Set(p);
                          if (e.target.checked) n.add(dl.id);
                          else n.delete(dl.id);
                          return n;
                        })
                      }
                    />
                    <span className="sr-only">Select {dl.title}</span>
                  </label>
                  <div className="dl-row-main">
                    <button className="dl-row-title" onClick={() => openEdit(dl.id)}>
                      {dl.title}
                    </button>
                    <div className="dl-row-meta">
                      {dl.course && <span className="dl-course">{dl.course}</span>}
                      <span>{o.ended ? `last: ${shortDate(dl.dueDate)}` : formatWhen(o)}</span>
                      {dl.recurrence?.freq === 'weekly' && (
                        <span className="dl-repeat">
                          <Icon name="repeat" size={12} /> every {WEEKDAYS[dl.recurrence.weekday]}
                          {dl.recurrence.until ? ` until ${shortDate(dl.recurrence.until)}` : ''}
                        </span>
                      )}
                      <span>{TYPE_LABEL[dl.type] ?? dl.type}</span>
                      <span className="muted">via {dl.source}</span>
                      {dl.originalTimezone !== HOME_ZONE && !dl.allDay && <span className="muted">set in {zoneShort(dl.originalTimezone)}</span>}
                    </div>
                  </div>
                  <select
                    className="dl-status"
                    aria-label={`Status of ${dl.title}`}
                    value={dl.status}
                    onChange={(e) => onUpdate(dl.id, (d) => ({ ...d, status: e.target.value }))}
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </li>
              );
            })}
          </ul>
        )}
        <div className="dl-review-foot">
          <button
            className="btn"
            disabled={!picked.size}
            onClick={() => exportIcs(deadlines.filter((d) => picked.has(d.id)), `${picked.size} selected`)}
          >
            <Icon name="calendar-add" size={16} /> Export selected (.ics)
          </button>
          <button className="btn btn-quiet" disabled={!deadlines.length} onClick={() => exportIcs(deadlines.filter((d) => d.status !== 'done'), 'all open deadlines')}>
            Export all open (.ics)
          </button>
          {picked.size > 0 && (
            <button className="btn btn-quiet" onClick={() => setPicked(new Set())}>
              Clear selection
            </button>
          )}
        </div>
        <p className="muted dl-help">
          Calendar files include alerts 1 day and 2 hours before (all-day items: 9 AM the day before). Weekly items
          repeat in your calendar too.
        </p>
      </section>
    </div>
  );
}
