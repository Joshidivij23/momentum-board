import { useMemo, useState } from 'react';
import { boardCounts, previewImport } from '../boardBackup.js';

const CONFIRM_WORD = 'REPLACE';
const SHOW_REMOVED = 8;

const countLine = (c) => `${c.cards} cards, ${c.deadlines} deadlines, ${c.postings} postings`;
const sizeOf = (bytes) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/**
 * Review screen for a board file: counts, what would be removed, then Merge or Replace.
 * Nothing changes until a button is pressed; Replace needs the word REPLACE typed in.
 */
export default function BoardImport({ file, current, onApply, onClose }) {
  const [mode, setMode] = useState('merge');
  const [typed, setTyped] = useState('');
  const { result, removed } = useMemo(() => previewImport(current, file.state, mode), [current, file, mode]);
  const canApply = mode === 'merge' || typed.trim() === CONFIRM_WORD;
  const exported = file.exportedAt ? new Date(file.exportedAt).toLocaleString() : 'unknown date';

  return (
    <div className="modal-backdrop">
      <div className="modal board-import" role="dialog" aria-modal="true" aria-label="Import a board file">
        <h2>Import a board file</h2>
        <dl className="sync-compare">
          <dt>This file</dt>
          <dd>
            {countLine(boardCounts(file.state))}
            <small className="muted">
              {file.name} · {sizeOf(file.size)} · exported {exported}
              {file.dropped > 0 && ` · ${file.dropped} broken record${file.dropped === 1 ? '' : 's'} skipped`}
            </small>
          </dd>
          <dt>This board now</dt>
          <dd>{countLine(boardCounts(current))}</dd>
          <dt>After import</dt>
          <dd>{countLine(boardCounts(result))}</dd>
        </dl>

        <div className="segmented two" role="radiogroup" aria-label="How to import">
          {[
            ['merge', 'Merge'],
            ['replace', 'Replace'],
          ].map(([id, label]) => (
            <button key={id} role="radio" aria-checked={mode === id} onClick={() => setMode(id)}>
              {label}
            </button>
          ))}
        </div>
        <p className="muted">
          {mode === 'merge'
            ? 'Keeps both. For a record in both, the more recently changed one wins, so an older file never undoes newer edits.'
            : 'The board becomes exactly the file. Anything not in the file is removed.'}
        </p>

        {removed.length > 0 && (
          <details className="import-removed">
            <summary>
              {removed.length} item{removed.length === 1 ? '' : 's'} would be removed
            </summary>
            <ul>
              {removed.slice(0, SHOW_REMOVED).map((r) => (
                <li key={`${r.col}:${r.id}`}>
                  {r.kind}: {r.title}
                </li>
              ))}
              {removed.length > SHOW_REMOVED && <li className="muted">and {removed.length - SHOW_REMOVED} more</li>}
            </ul>
          </details>
        )}

        {mode === 'replace' && (
          <div className="import-warning">
            <p>
              Replace also overwrites the shared board on the server and on every linked device the next time they
              sync. This device keeps a backup copy, and you can Undo right after.
            </p>
            <label>
              Type {CONFIRM_WORD} to confirm
              <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
            </label>
          </div>
        )}

        <div className="modal-actions">
          <button className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!canApply} onClick={() => onApply(mode)}>
            {mode === 'merge' ? 'Merge into this board' : 'Replace this board'}
          </button>
        </div>
      </div>
    </div>
  );
}
