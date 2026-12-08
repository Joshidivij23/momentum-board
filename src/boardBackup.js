/**
 * Whole-board export / import (the "Your data" links in the header's settings menu).
 * Works with no server: the file is made and read in the browser only.
 *
 * File: { app: "momentum-board", schema_version: 1, exported_at: ISO, state: <board state> }, where the state is
 * everything in localStorage `momentum-board/v1` (cards, completed, progress, myPostings, deadlines, maps,
 * _deleted, _keyTimes, _savedAt). Prefs, the sync link, the photo glossary and one-time backups live under
 * other keys, so they are never in the file.
 *
 * Plain ESM (only imports syncMerge.js, also plain) so Node tests can load it directly.
 */
import { COLLECTIONS, mergeStates } from './syncMerge.js';

export const EXPORT_APP = 'momentum-board';
export const SCHEMA_VERSION = 1;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024; // same as the server's body limit
export const PRE_IMPORT_PREFIX = 'momentum-board/v1-pre-import-';
export const KEEP_PRE_IMPORT = 3;

const pad = (n) => String(n).padStart(2, '0');

export function buildExport(state, now = Date.now()) {
  return { app: EXPORT_APP, schema_version: SCHEMA_VERSION, exported_at: new Date(now).toISOString(), state };
}

export function exportFileName(now = Date.now()) {
  const d = new Date(now);
  return `momentum-board-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Checks a file's text. Returns { state, exportedAt, dropped } or { error } (a short plain sentence).
 * Records that aren't objects or have no id are dropped and counted; a collection that isn't a list is refused.
 */
export function readImport(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    return { error: 'the file is not valid JSON.' };
  }
  if (!isObj(file) || file.app !== EXPORT_APP) return { error: 'this is not a Momentum Board export.' };
  if (file.schema_version !== SCHEMA_VERSION) {
    return { error: `the file uses format version ${JSON.stringify(file.schema_version)}; this board reads version ${SCHEMA_VERSION}.` };
  }
  const state = file.state;
  if (!isObj(state) || !Array.isArray(state.cards)) return { error: 'the file has no list of cards.' };

  const out = { ...state };
  let dropped = 0;
  for (const [col, key] of Object.entries(COLLECTIONS)) {
    if (state[col] === undefined) continue;
    if (!Array.isArray(state[col])) return { error: `"${col}" in the file is not a list.` };
    out[col] = state[col].filter((r) => isObj(r) && r[key] != null && r[key] !== '');
    dropped += state[col].length - out[col].length;
  }
  if (!Array.isArray(out.completed)) out.completed = [];
  return { state: out, exportedAt: typeof file.exported_at === 'string' ? file.exported_at : null, dropped };
}

/** What the review screen shows for a board. */
export const boardCounts = (s) => ({
  cards: (s?.cards ?? []).length,
  deadlines: (s?.deadlines ?? []).length,
  postings: (s?.myPostings ?? []).length,
});

const LABEL = { cards: 'Card', completed: 'Done', progress: 'Points', myPostings: 'Posting', deadlines: 'Deadline' };

/**
 * The board after import, and every record of the current board it would remove.
 * merge: mergeStates(file, current) — newer updatedAt wins per record, ties keep the current one, tombstones count.
 * replace: the file as it is.
 */
export function previewImport(current, fileState, mode) {
  const result = mode === 'merge' ? mergeStates(fileState, current) : fileState;
  const removed = [];
  for (const [col, key] of Object.entries(COLLECTIONS)) {
    const keep = new Set((result?.[col] ?? []).map((r) => r[key]));
    for (const r of current?.[col] ?? []) {
      if (!keep.has(r[key])) removed.push({ col, id: r[key], kind: LABEL[col], title: r.title || r[key] });
    }
  }
  return { result, removed };
}

/** Keeps the `keep` newest pre-import copies (keys end in an ISO time, so they sort by age) and removes the rest. */
export function prunePreImport(store, keep = KEEP_PRE_IMPORT) {
  const keys = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k?.startsWith(PRE_IMPORT_PREFIX)) keys.push(k);
  }
  const old = keys.sort().slice(0, Math.max(0, keys.length - keep));
  for (const k of old) store.removeItem(k);
  return old;
}
