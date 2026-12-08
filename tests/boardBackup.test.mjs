// Whole-board export / import (src/boardBackup.js). Fake data only ("Example Co"). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { canonical } from '../src/syncMerge.js';
import {
  PRE_IMPORT_PREFIX,
  buildExport,
  previewImport,
  prunePreImport,
  readImport,
} from '../src/boardBackup.js';

const T = Date.UTC(2026, 11, 1); // fixed times so results never depend on the clock
const card = (id, title, updatedAt, extra = {}) => ({ id, column: 'ideas', type: 'job', title, updatedAt, createdAt: T, lastTouched: T, ...extra });

const board = () => ({
  cards: [card('c1', 'Firmware Intern @ Example Co', T), card('c2', 'Robotics Intern @ Example Co', T + 1000)],
  completed: [{ entryId: 'e1', title: 'Thank-you note to Example Co', points: 10, completedAt: T, updatedAt: T }],
  progress: [],
  myPostings: [{ key: 'example.com/jobs/1', title: 'Embedded Intern', company: 'Example Co', updatedAt: T }],
  deadlines: [{ id: 'd1', title: 'HW 1', course: 'EX 101', dueDate: '2026-12-10', updatedAt: T }],
  coSeen: { 'example.com/jobs/2': true },
  coDismissed: {},
  _deleted: { 'cards:c-old': T - 5000 },
  _keyTimes: { 'coSeen:example.com/jobs/2': T },
  _savedAt: T + 1000,
  demoRemoved: true,
});

const fileText = (over) => JSON.stringify({ app: 'momentum-board', schema_version: 1, exported_at: new Date(T).toISOString(), state: board(), ...over });

test('export then import gives back the same state', () => {
  const state = board();
  const text = JSON.stringify(buildExport(state, T));
  const read = readImport(text);
  assert.equal(read.error, undefined);
  assert.equal(read.dropped, 0);
  assert.equal(read.exportedAt, new Date(T).toISOString());
  assert.equal(canonical(read.state), canonical(state));
});

test('export header has app, schema_version and an ISO exported_at', () => {
  const out = buildExport(board(), T);
  assert.equal(out.app, 'momentum-board');
  assert.equal(out.schema_version, 1);
  assert.equal(out.exported_at, '2026-12-01T00:00:00.000Z');
  assert.equal(out.state._deleted['cards:c-old'], T - 5000); // tombstones travel with the file
  assert.equal(out.state._keyTimes['coSeen:example.com/jobs/2'], T);
});

test('merging an older file does not overwrite a newer card', () => {
  const current = board();
  current.cards[0] = card('c1', 'Firmware Intern @ Example Co', T + 9000, { column: 'applied', notes: 'sent' });
  const older = board(); // same card c1, still in Queue, changed earlier
  const { result } = previewImport(current, older, 'merge');
  const c1 = result.cards.find((c) => c.id === 'c1');
  assert.equal(c1.column, 'applied');
  assert.equal(c1.updatedAt, T + 9000);
});

test('merge keeps the file record when it is newer, with its own updatedAt', () => {
  const current = board();
  const newer = board();
  newer.cards[1] = card('c2', 'Robotics Intern @ Example Co', T + 50_000, { column: 'interviewing' });
  const { result } = previewImport(current, newer, 'merge');
  const c2 = result.cards.find((c) => c.id === 'c2');
  assert.equal(c2.column, 'interviewing');
  assert.equal(c2.updatedAt, T + 50_000); // not restamped
});

test('a bad app, schema_version or cards value is refused', () => {
  assert.match(readImport(fileText({ app: 'other-app' })).error, /not a Momentum Board export/);
  assert.match(readImport(fileText({ schema_version: 2 })).error, /version 2/);
  assert.match(readImport(fileText({ schema_version: '1' })).error, /version "1"/);
  assert.match(readImport(fileText({ state: { ...board(), cards: 'nope' } })).error, /no list of cards/);
  assert.match(readImport(fileText({ state: { ...board(), deadlines: {} } })).error, /"deadlines" in the file is not a list/);
  assert.match(readImport('{not json').error, /not valid JSON/);
});

test('broken records are dropped and counted', () => {
  const state = board();
  state.cards.push(null, { title: 'no id @ Example Co' });
  const read = readImport(fileText({ state }));
  assert.equal(read.dropped, 2);
  assert.equal(read.state.cards.length, 2);
});

test('deletions are listed: replace removes what the file lacks', () => {
  const current = board();
  const file = board();
  file.cards = file.cards.filter((c) => c.id !== 'c2');
  file.deadlines = [];
  const { removed } = previewImport(current, file, 'replace');
  assert.deepEqual(
    removed.map((r) => `${r.kind}: ${r.title}`).sort(),
    ['Card: Robotics Intern @ Example Co', 'Deadline: HW 1']
  );
});

test('deletions are listed: merge removes a card the file deleted later', () => {
  const current = board();
  const file = board();
  file.cards = file.cards.filter((c) => c.id !== 'c1');
  file._deleted = { ...file._deleted, 'cards:c1': T + 20_000 }; // deleted after the current copy was changed
  const { result, removed } = previewImport(current, file, 'merge');
  assert.equal(result.cards.some((c) => c.id === 'c1'), false);
  assert.deepEqual(removed.map((r) => r.id), ['c1']);
  assert.equal(result._deleted['cards:c1'], T + 20_000); // tombstone kept
});

test('merge into an empty board takes the whole file', () => {
  const empty = { cards: [], completed: [], progress: [], demoRemoved: true };
  const { result, removed } = previewImport(empty, board(), 'merge');
  assert.equal(result.cards.length, 2);
  assert.equal(result.deadlines.length, 1);
  assert.equal(removed.length, 0);
});

test('only the 3 newest pre-import copies are kept', () => {
  const store = new Map([
    ['momentum-board/prefs', '{}'],
    ['momentum-board/v1', '{}'],
    ...['2026-12-01', '2026-12-03', '2026-12-02', '2026-12-05', '2026-12-04'].map((d) => [`${PRE_IMPORT_PREFIX}${d}T10:00:00.000Z`, '{}']),
  ]);
  const fake = {
    get length() {
      return store.size;
    },
    key: (i) => [...store.keys()][i] ?? null,
    removeItem: (k) => store.delete(k),
  };
  const removed = prunePreImport(fake);
  assert.deepEqual(removed, [`${PRE_IMPORT_PREFIX}2026-12-01T10:00:00.000Z`, `${PRE_IMPORT_PREFIX}2026-12-02T10:00:00.000Z`]);
  assert.deepEqual(
    [...store.keys()].filter((k) => k.startsWith(PRE_IMPORT_PREFIX)).map((k) => k.slice(PRE_IMPORT_PREFIX.length, PRE_IMPORT_PREFIX.length + 10)).sort(),
    ['2026-12-03', '2026-12-04', '2026-12-05']
  );
  assert.ok(store.has('momentum-board/prefs') && store.has('momentum-board/v1'));
});
