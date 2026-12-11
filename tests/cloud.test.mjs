// Cloud sync: saving with revisions and merging (src/cloudRemote.js), with a fake database. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudRemote, parseSignIn } from '../src/cloudRemote.js';

const card = (id, updatedAt, title = id) => ({ id, title, column: 'ideas', updatedAt });
const board = (cards, savedAt = 1) => ({ cards, _savedAt: savedAt });

/** One row in memory, like the boards table; counts full downloads. */
function fakeDb() {
  const db = {
    row: null,
    downloads: 0,
    async read(seen) {
      if (!db.row || db.row.rev === seen) return null;
      db.downloads++;
      return structuredClone(db.row);
    },
    async insert(state) {
      if (db.row) return false;
      db.row = structuredClone({ state, rev: 1 });
      return true;
    },
    async update(state, rev) {
      if (db.row?.rev !== rev) return false;
      db.row = structuredClone({ state, rev: rev + 1 });
      return true;
    },
  };
  return db;
}
const ids = (s) => s.cards.map((c) => c.id).sort();

test('first save creates the board, the next one raises the revision', async () => {
  const db = fakeDb();
  const r = createCloudRemote(db);
  assert.equal(await r.get(), null);
  await r.put(board([card('a', 1)]));
  assert.equal(db.row.rev, 1);
  await r.put(board([card('a', 5, 'new')], 5));
  assert.equal(db.row.rev, 2);
  assert.equal(db.row.state.cards[0].title, 'new');
});

test('two devices saving at once: both changes are kept', async () => {
  const db = fakeDb();
  const [pc, phone] = [createCloudRemote(db), createCloudRemote(db)];
  await pc.put(board([card('a', 1)]));
  await phone.get();
  await pc.put(board([card('a', 1), card('b', 2)], 2));
  const after = await phone.put(board([card('a', 1), card('c', 3)], 3));
  assert.deepEqual(ids(after), ['a', 'b', 'c']);
  assert.deepEqual(ids(db.row.state), ['a', 'b', 'c']);
});

test('two devices making the first save at once', async () => {
  const db = fakeDb();
  const read = db.read;
  db.read = async () => {
    db.read = read;
    db.row = { state: board([card('x', 1)]), rev: 1 }; // the other device got there right after this look
    return null;
  };
  assert.deepEqual(ids(await createCloudRemote(db).put(board([card('y', 1)]))), ['x', 'y']);
});

test('a card deleted on one device stays deleted when the other saves an old copy', async () => {
  const db = fakeDb();
  const [pc, phone] = [createCloudRemote(db), createCloudRemote(db)];
  const start = board([card('a', 1), card('b', 1)]);
  await pc.put(start);
  await pc.put({ ...board([card('a', 1)], 9), _deleted: { 'cards:b': 9 } });
  assert.deepEqual(ids(await phone.put(start)), ['a']);
});

test('an unchanged board is neither downloaded nor saved again', async () => {
  const db = fakeDb();
  const r = createCloudRemote(db);
  await r.put(board([card('a', 1)]));
  const state = await r.get();
  await r.put(mergeable(state));
  await r.get();
  assert.equal(db.downloads, 0);
  const { rev } = db.row;
  await r.put(await r.get());
  assert.equal(db.row.rev, rev);
  await r.get({ fresh: true });
  assert.equal(db.downloads, 1);
});
const mergeable = (s) => structuredClone(s);

test('it gives up (so the board shows offline) instead of looping forever', async () => {
  const db = fakeDb();
  db.row = { state: board([card('a', 1)]), rev: 1 };
  db.update = async () => false;
  await assert.rejects(createCloudRemote(db).put(board([card('b', 1)])));
});

test('sign-in: reads the emailed link, a Gmail-wrapped link or a code, and nothing else', () => {
  const host = 'example.supabase.co';
  const link = `https://${host}/auth/v1/verify?token=abc123&type=magiclink&redirect_to=https://example.com/`;
  assert.deepEqual(parseSignIn(` ${link} `, host), { token_hash: 'abc123' });
  assert.deepEqual(parseSignIn(`https://www.google.com/url?q=${encodeURIComponent(link)}`, host), { token_hash: 'abc123' });
  assert.deepEqual(parseSignIn('123456', host), { token: '123456' });
  for (const bad of ['', 'hello', 'https://evil.example/verify?token=x', `https://${host}/`]) assert.equal(parseSignIn(bad, host), null);
});
