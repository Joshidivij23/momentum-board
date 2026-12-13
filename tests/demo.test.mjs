// Public-build demo cards (src/demo.js): shown only while the board is empty, never saved. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { isDemo, showDemo, visibleCards } from '../src/demo.js';
import { buildExport, previewImport, readImport } from '../src/boardBackup.js';
import { stampChanges } from '../src/syncMerge.js';

const T = Date.UTC(2026, 11, 1);
const empty = () => ({ cards: [], completed: [], progress: [], demoRemoved: true });
const realCard = { id: 'c1', column: 'ideas', type: 'job', title: 'Firmware Intern @ Example Co', createdAt: T, lastTouched: T };

test('an empty board shows Example Co demo cards, but its state holds none', () => {
  const state = empty();
  const shown = visibleCards(state, { now: T });
  assert.ok(shown.length > 0);
  assert.ok(shown.every((c) => isDemo(c) && c.demo === true));
  assert.ok(shown.filter((c) => c.type === 'job').every((c) => c.title.includes('Example Co')));
  assert.equal(state.cards.length, 0);
});

test('demo cards disappear on the first real add', () => {
  const next = stampChanges(empty(), { ...empty(), cards: [realCard] }, T);
  assert.equal(showDemo(next), false);
  assert.deepEqual(visibleCards(next).map((c) => c.id), ['c1']);
});

test('any real record (e.g. a deadline) also hides them', () => {
  assert.equal(showDemo({ ...empty(), deadlines: [{ id: 'd1', title: 'HW 1' }] }), false);
});

test('export of an empty board carries no demo cards', () => {
  const read = readImport(JSON.stringify(buildExport(empty(), T)));
  assert.equal(read.state.cards.length, 0);
});

test('merge-importing into an empty board brings only the file, never demo cards', () => {
  const file = { ...empty(), cards: [realCard] };
  const { result, removed } = previewImport(empty(), file, 'merge');
  assert.deepEqual(result.cards.map((c) => c.id), ['c1']);
  assert.equal(result.cards.some(isDemo), false);
  assert.equal(removed.length, 0);
  assert.equal(showDemo(result), false);
});

test('the demo can be switched off (normal PC build)', () => {
  assert.deepEqual(visibleCards(empty(), { enabled: false }), []);
});

/* ---------- example postings + sample candidate: the public demo's JD match ---------- */

import { DEMO_PROFILE, demoPostings } from '../src/demo.js';
import { scoreJd } from '../src/jdScore.js';

test('example postings are fake, keyed as demo and never on a real job board', () => {
  const list = demoPostings(T);
  assert.equal(list.length, 3);
  for (const p of list) {
    assert.ok(isDemo(p.key));
    assert.equal(p.company, 'Example Co');
    assert.match(p.url, /^https:\/\/example\.com\//);
    assert.equal(p.status, 'pending');
  }
  assert.equal(DEMO_PROFILE.sample, true);
});

test('the examples show the range: a strong fit, a maybe, and one capped by export control', () => {
  const [strong, maybe, capped] = demoPostings(T).map((p) => scoreJd(p.description, p, DEMO_PROFILE));
  assert.equal(strong.band.label, 'Strong');
  assert.deepEqual(strong.gates, []);
  assert.ok(maybe.score >= 3 && maybe.score < 4, `maybe scored ${maybe.score}`);
  assert.ok(maybe.skills.related.length > 0 && maybe.skills.missing.length > 0, 'shows related and missing skills');
  assert.equal(capped.gates[0].id, 'export-control');
  assert.equal(capped.score, 1);
});
