import { canonical, mergeStates } from './syncMerge.js';

const MAX_TRIES = 5;

/**
 * Cloud copy of one person's board (one row: state + rev). `db` does the actual calls (src/cloud.js; a fake in tests):
 * - read(seenRev): the row { state, rev }, or null when there is none or it is still at seenRev;
 * - insert(state): first save, as rev 1; false when the row already exists;
 * - update(state, rev): saves as rev + 1 only if the row is still at rev; false when another device saved first.
 *
 * So a save never overwrites another device's: it is merged with what is there (syncMerge.js) and tried again.
 */
export function createCloudRemote(db) {
  let known = null; // the row as last seen, so an unchanged board isn't downloaded again

  const get = async ({ fresh = false } = {}) => {
    const seen = fresh || !known ? null : known.rev;
    const row = await db.read(seen);
    if (row) known = row;
    else if (seen === null) known = null;
    return known?.state ?? null;
  };

  const put = async (local) => {
    for (let i = 0; i < MAX_TRIES; i++) {
      if (!known) await get();
      // Through JSON, so it compares equal to what the database gives back.
      const state = JSON.parse(JSON.stringify(mergeStates(local, known?.state)));
      if (known && canonical(state) === canonical(known.state)) return known.state;
      const rev = known?.rev ?? 0;
      if (known ? await db.update(state, rev) : await db.insert(state)) {
        known = { state, rev: rev + 1 };
        return state;
      }
      known = null; // another device saved first: read its version and merge again
    }
    throw new Error('cloud save: the board kept changing');
  };

  return { get, put };
}

/**
 * What was pasted to finish signing in: the link from the email (also when wrapped by Gmail) or a numeric code.
 * Returns { token_hash } | { token } | null. Only links to our own Supabase project (`host`) count.
 */
export function parseSignIn(text, host) {
  const t = text.trim();
  if (/^\d{6,10}$/.test(t)) return { token: t };
  try {
    let url = new URL(t);
    const inner = url.searchParams.get('q') ?? url.searchParams.get('url');
    if (url.host !== host && inner) url = new URL(inner);
    if (url.host !== host) return null;
    const token_hash = url.searchParams.get('token_hash') ?? url.searchParams.get('token');
    return token_hash ? { token_hash } : null;
  } catch {
    return null;
  }
}
