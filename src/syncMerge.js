/**
 * Board-state merge shared by the browser (src/storage.js) and the server (server/index.mjs).
 * Plain ESM with no imports so Node can load it directly.
 *
 * Rules: last write wins per record (cards by id; completed/progress entries by entryId) using
 * `updatedAt`. Deletions leave a tombstone in `_deleted` so they don't come back from another device.
 * Records with no timestamp (data from before sync existed) are kept; nothing is dropped unless a newer
 * tombstone says so. Map keys (coSeen, coDismissed) work the same way using `_keyTimes`.
 */

// myPostings: links you added yourself on the Postings page (see addMyPosting in src/careerOps.js).
// deadlines: the Deadlines page planner (see src/deadlines.js), separate from board cards.
export const COLLECTIONS = { cards: 'id', completed: 'entryId', progress: 'entryId', myPostings: 'key', deadlines: 'id' };
const MAPS = ['coSeen', 'coDismissed'];
const META = new Set(['_deleted', '_keyTimes', '_savedAt', ...Object.keys(COLLECTIONS), ...MAPS]);

const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/** True when a state holds anything worth keeping (cards, history or points). */
export const hasBoardData = (s) =>
  !!s && Object.keys(COLLECTIONS).some((c) => arr(s[c]).length > 0);

/**
 * Called on every local change: stamps changed records with updatedAt and records deletions.
 * Unchanged records keep their object identity, so only real edits get a new timestamp.
 */
export function stampChanges(prev, next, now = Date.now()) {
  if (prev === next) return next;
  const out = { ...next, _deleted: { ...obj(next._deleted) }, _keyTimes: { ...obj(next._keyTimes) }, _savedAt: now };

  for (const [col, key] of Object.entries(COLLECTIONS)) {
    const before = new Map(arr(prev?.[col]).map((r) => [r[key], r]));
    const nextList = arr(next[col]);
    out[col] = nextList.map((r) => (before.get(r[key]) === r ? r : { ...r, updatedAt: now }));
    const still = new Set(nextList.map((r) => r[key]));
    for (const id of before.keys()) if (!still.has(id)) out._deleted[`${col}:${id}`] = now;
    for (const r of out[col]) delete out._deleted[`${col}:${r[key]}`];
  }

  for (const m of MAPS) {
    const a = obj(prev?.[m]);
    const b = obj(next[m]);
    for (const k of Object.keys(b)) {
      if (a[k] !== b[k]) out._keyTimes[`${m}:${k}`] = now;
      delete out._deleted[`${m}:${k}`];
    }
    for (const k of Object.keys(a)) if (!(k in b)) out._deleted[`${m}:${k}`] = now;
  }
  return out;
}

/**
 * Merge two board states. `a` is the incoming/local side, `b` the stored/server side; ties go to `b`.
 */
export function mergeStates(a, b) {
  if (!a) return b;
  if (!b) return a;
  const deletedA = obj(a._deleted);
  const deletedB = obj(b._deleted);
  const timesA = obj(a._keyTimes);
  const timesB = obj(b._keyTimes);
  const newer = (a._savedAt ?? 0) > (b._savedAt ?? 0) ? a : b;
  const older = newer === a ? b : a;

  // Scalars (demoRemoved, migration flags…) come from the most recently saved side.
  const out = {};
  for (const [k, v] of Object.entries(older)) if (!META.has(k)) out[k] = v;
  for (const [k, v] of Object.entries(newer)) if (!META.has(k)) out[k] = v;
  if (a.demoRemoved || b.demoRemoved) out.demoRemoved = true;

  const _deleted = { ...deletedB };
  for (const [k, t] of Object.entries(deletedA)) _deleted[k] = Math.max(t, _deleted[k] ?? 0);
  const _keyTimes = { ...timesB };
  for (const [k, t] of Object.entries(timesA)) _keyTimes[k] = Math.max(t, _keyTimes[k] ?? 0);

  for (const [col, key] of Object.entries(COLLECTIONS)) {
    const mapA = new Map(arr(a[col]).map((r) => [r[key], r]));
    const mapB = new Map(arr(b[col]).map((r) => [r[key], r]));
    // Present: its updatedAt (0 if never stamped). Absent: its tombstone time, or -1 if it never knew it.
    const time = (rec, deleted, id) => (rec ? rec.updatedAt ?? 0 : deleted[`${col}:${id}`] ?? -1);
    const pick = (id) => {
      const ra = mapA.get(id);
      const rb = mapB.get(id);
      // The newer side wins, including "deleted" (undefined). A side that never had it is -1, so it never wins.
      return time(ra, deletedA, id) > time(rb, deletedB, id) ? ra : rb;
    };
    // Order follows the most recently saved side; records only the other side has go after.
    const order = [...new Set([...arr(newer[col]), ...arr(older[col])].map((r) => r[key]))];
    out[col] = order.map(pick).filter(Boolean);
    for (const r of out[col]) delete _deleted[`${col}:${r[key]}`];
  }

  // The same career-ops / Job Bot role added on two devices before they synced: keep one card, the one
  // changed most recently (so a move made on either device survives), oldest first on a tie.
  const roleKey = (c) => (c.coKey ? `co:${c.coKey}` : c.jobId ? `job:${c.jobId}` : null);
  const keep = new Map();
  for (const c of out.cards) {
    const k = roleKey(c);
    const best = k && keep.get(k);
    if (!k) continue;
    const newer = best && ((c.updatedAt ?? 0) > (best.updatedAt ?? 0) ||
      ((c.updatedAt ?? 0) === (best.updatedAt ?? 0) && (c.createdAt ?? 0) < (best.createdAt ?? 0)));
    if (!best || newer) keep.set(k, c);
  }
  out.cards = out.cards.filter((c) => !roleKey(c) || keep.get(roleKey(c)) === c);

  for (const m of MAPS) {
    const ma = obj(a[m]);
    const mb = obj(b[m]);
    const res = {};
    // Same rule as records: present = its add time (0 if unknown), absent = its tombstone (-1 if none).
    for (const k of new Set([...Object.keys(ma), ...Object.keys(mb)])) {
      const ta = k in ma ? timesA[`${m}:${k}`] ?? 0 : deletedA[`${m}:${k}`] ?? -1;
      const tb = k in mb ? timesB[`${m}:${k}`] ?? 0 : deletedB[`${m}:${k}`] ?? -1;
      const src = ta > tb ? ma : mb;
      if (k in src) {
        res[k] = src[k];
        delete _deleted[`${m}:${k}`];
      }
    }
    out[m] = res;
  }

  out._deleted = _deleted;
  out._keyTimes = _keyTimes;
  out._savedAt = Math.max(a._savedAt ?? 0, b._savedAt ?? 0);
  return out;
}

/** Stable JSON for comparing states (key order independent). */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}
