import { useCallback, useEffect, useRef, useState } from 'react';
import { account, cloud, SignedOut } from './cloud.js';
import { readLocal, writeLocal, writeLocalOnce } from './localStore.js';
import { COLLECTIONS, canonical, hasBoardData, mergeStates, stampChanges } from './syncMerge.js';

export { readLocal, removeLocal, writeLocal, writeLocalOnce } from './localStore.js';

/**
 * Board storage: the server is shared by every device; localStorage is this device's cache and the fallback
 * when the server can't be reached. The server is your Supabase row when signed in (src/cloud.js), else this
 * PC's board server (see server/index.mjs). Signing in or out reloads the page, so it never changes while the
 * board is open, and each account has its own cache.
 *
 * Safety rules:
 * - The board as it was before sync is copied once to PRE_SYNC_BACKUP and never touched again.
 * - Server data only replaces this device's copy after the device is linked, and a device is only
 *   linked once its upload has been read back from the server and checked (migration verified).
 * - A device that already has its own board and meets a non-empty server asks before anything is merged.
 */

const BOARD_KEY = account ? account.boardKey : 'momentum-board/v1';
const PRE_SYNC_BACKUP = 'momentum-board/v1-pre-sync-backup';
const LINK_KEY = account ? `momentum-board/sync:${account.id}` : 'momentum-board/sync';
const SAVE_DELAY_MS = 700;
const RETRY_MS = 30_000;
const TIMEOUT_MS = 6_000;

/* ---------- server ---------- */

/* global __PUBLIC__ */
/** This PC's board server; left out of the public build. */
const lan = __PUBLIC__
  ? null
  : async (method, state) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
      try {
        const res = await fetch('/api/state', {
          method,
          cache: 'no-store',
          signal: ctrl.signal,
          headers: state ? { 'Content-Type': 'application/json' } : undefined,
          body: state ? JSON.stringify({ state }) : undefined,
        });
        // `vite preview`/`vite dev` without the server answer with index.html: treat as offline.
        if (!res.ok || !(res.headers.get('content-type') ?? '').includes('application/json')) {
          throw new Error(`sync ${method} ${res.status}`);
        }
        return (await res.json()).state ?? null;
      } finally {
        clearTimeout(timer);
      }
    };

/** Where the shared board lives: { get({ fresh }), put(state) }, both answering with the shared state. */
const remote = account ? cloud : lan && { get: () => lan('GET'), put: (state) => lan('PUT', state) };

/** Every record of `local` is in `server` with the same content (order and extra server records aside). */
function contains(server, local) {
  return Object.entries(COLLECTIONS).every(([col, key]) => {
    const have = new Map((server?.[col] ?? []).map((r) => [r[key], canonical(r)]));
    return (local?.[col] ?? []).every((r) => have.get(r[key]) === canonical(r));
  });
}

const sameBoard = (a, b) => contains(a, b) && contains(b, a);

export const boardSummary = (s) => {
  const cards = s?.cards ?? [];
  return {
    cards: cards.length,
    applied: cards.filter((c) => c.column === 'applied').length,
    done: (s?.completed ?? []).length,
    points: [...(s?.completed ?? []), ...(s?.progress ?? [])].reduce((n, e) => n + (e.points ?? 0), 0),
  };
};

/* ---------- hook ---------- */

/**
 * Drop-in for usePersistentState(BOARD_KEY, initial). Returns [data, setData, sync] where
 * setData(update, { stamp }) stamps changes unless stamp is false, and sync is
 * { status, ready, lastSyncedAt, choice, resolveChoice }.
 * status: connecting | saving | synced | offline | signed-out | local-only | needs-choice
 *
 * The public build (GitHub Pages, __PUBLIC__) uses useLocalBoardState until you sign in: this browser only.
 */
export const useBoardState = remote ? useSyncedBoardState : useLocalBoardState;

const LOCAL_ONLY = { status: 'local-only', ready: true, lastSyncedAt: null, choice: null, resolveChoice: () => {} };

/** Public build, not signed in: the board lives in this browser's localStorage only. Same return shape as below. */
function useLocalBoardState(initial) {
  const [data, setRaw] = useState(() => readLocal(BOARD_KEY) ?? (typeof initial === 'function' ? initial() : initial));
  // Same stamping as the synced hook, so export/import and merging work the same way.
  const setData = useCallback((update, { stamp = true } = {}) => {
    setRaw((prev) => {
      const next = typeof update === 'function' ? update(prev) : update;
      return stamp ? stampChanges(prev, next) : next;
    });
  }, []);
  useEffect(() => {
    writeLocal(BOARD_KEY, data);
  }, [data]);
  return [data, setData, LOCAL_ONLY];
}

function useSyncedBoardState(initial) {
  const [data, setRaw] = useState(() => readLocal(BOARD_KEY) ?? (typeof initial === 'function' ? initial() : initial));
  const [status, setStatus] = useState('connecting');
  const [ready, setReady] = useState(false);
  const [choice, setChoice] = useState(null); // { local, server } summaries while asking
  const [lastSyncedAt, setLastSyncedAt] = useState(null);

  const dataRef = useRef(data);
  dataRef.current = data;
  const linked = useRef(!!readLocal(LINK_KEY)?.verified);
  const pausedRef = useRef(false); // "Not now": this device stays local for this session
  const serverRef = useRef(null); // server state while asking
  const lastSynced = useRef(null); // canonical() of the last state the server confirmed
  const pulling = useRef(false);

  // The board as it was before sync existed, kept untouched in its own key. (Signed in: the signed-out copy stays.)
  useEffect(() => {
    if (account) return;
    try {
      const raw = localStorage.getItem(BOARD_KEY);
      if (raw) writeLocalOnce(PRE_SYNC_BACKUP, raw);
    } catch {
      /* storage blocked */
    }
  }, []);

  // Local edits: stamp changed records (updatedAt) and record deletions so merging is per card.
  // { stamp: false } is for a state that already carries its own times and tombstones (a merged import):
  // records keep their original updatedAt, so a merged file never looks newer than it is.
  const setData = useCallback((update, { stamp = true } = {}) => {
    setRaw((prev) => {
      const next = typeof update === 'function' ? update(prev) : update;
      return stamp ? stampChanges(prev, next) : next;
    });
  }, []);

  // This device's cache. Before linking, `data` only ever holds this device's own edits.
  useEffect(() => {
    writeLocal(BOARD_KEY, data);
  }, [data]);

  /**
   * Take a server-confirmed state without losing edits made while the request was in flight.
   * Returns true when this device still has changes the server lacks (the save effect sends them).
   */
  const adopt = useCallback((server) => {
    const cur = dataRef.current;
    const merged = mergeStates(cur, server);
    lastSynced.current = canonical(server);
    setLastSyncedAt(Date.now());
    if (canonical(merged) !== canonical(cur)) {
      // If an edit landed in between, merge onto that instead of replacing it.
      setRaw((c) => (c === cur ? merged : mergeStates(c, server)));
    }
    return canonical(merged) !== lastSynced.current;
  }, []);

  const failed = (e) => (e instanceof SignedOut ? 'signed-out' : 'offline');
  const settled = (pending) => setStatus(pending ? 'saving' : 'synced');

  const link = (detail) => {
    linked.current = true;
    writeLocal(LINK_KEY, { verified: true, linkedAt: new Date().toISOString(), ...detail });
  };

  /** Upload this device's board, read it back, and only link when everything arrived intact. */
  const uploadAndVerify = useCallback(
    async (how) => {
      const local = dataRef.current;
      const merged = await remote.put(local);
      const check = await remote.get({ fresh: true });
      if (!contains(merged, local) || !contains(check, local)) {
        setStatus('offline');
        console.warn('Board sync: upload could not be verified; staying on this device only.');
        return false;
      }
      link({ how, uploaded: boardSummary(local) });
      settled(adopt(check));
      return true;
    },
    [adopt]
  );

  const pull = useCallback(async () => {
    if (pulling.current || pausedRef.current || serverRef.current) return;
    pulling.current = true;
    try {
      const server = await remote.get();
      const local = dataRef.current;
      if (linked.current) {
        // Merge the shared board in; if that leaves local edits the server lacks, the save effect sends them.
        let pending = adopt(server ?? (await remote.put(local)));
        // Edits made while offline: send them now (the server merges, so this never overwrites).
        if (pending) pending = adopt(await remote.put(dataRef.current));
        settled(pending);
      } else if (!hasBoardData(server)) {
        // First device: migrate this browser's board to the server (verified before linking).
        if (hasBoardData(local)) await uploadAndVerify('migrated');
        else {
          link({ how: 'empty' });
          settled(adopt(await remote.put(local)));
        }
      } else if (!hasBoardData(local) || sameBoard(server, local)) {
        // Nothing of its own on this device (e.g. a new phone): just use the shared board.
        link({ how: 'joined' });
        settled(adopt(server));
      } else {
        // This device has its own board and the server has a different one: ask first.
        serverRef.current = server;
        setChoice({ local: boardSummary(local), server: boardSummary(server) });
        setStatus('needs-choice');
      }
    } catch (e) {
      setStatus(failed(e));
    } finally {
      pulling.current = false;
      setReady(true);
    }
  }, [adopt, uploadAndVerify]);

  const resolveChoice = useCallback(
    async (how) => {
      const server = serverRef.current;
      setChoice(null);
      if (how === 'later') {
        pausedRef.current = true;
        serverRef.current = null;
        setStatus('local-only');
        return;
      }
      // Either way, this device's own board is kept in this browser first; no backup, no change.
      if (!writeLocalOnce(`momentum-board/v1-device-backup-${new Date().toISOString()}`, dataRef.current)) {
        pausedRef.current = true;
        serverRef.current = null;
        setStatus('local-only');
        return;
      }
      serverRef.current = null;
      try {
        if (how === 'merge') await uploadAndVerify('merged');
        else {
          link({ how: 'used-shared' });
          lastSynced.current = canonical(server);
          setLastSyncedAt(Date.now());
          setRaw(server); // replaces this device's copy (backed up just above)
          setStatus('synced');
        }
      } catch {
        setStatus('offline');
      }
    },
    [uploadAndVerify]
  );

  // Load on open, on tab refocus and when the network comes back; retry every 30s while offline.
  useEffect(() => {
    pull();
    const onVisible = () => document.visibilityState === 'visible' && pull();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', pull);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', pull);
    };
  }, [pull]);

  useEffect(() => {
    if (status !== 'offline') return;
    const id = setInterval(pull, RETRY_MS);
    return () => clearInterval(id);
  }, [status, pull]);

  // Save every change (debounced) once this device is linked.
  useEffect(() => {
    if (!ready || !linked.current || pausedRef.current || serverRef.current) return;
    if (canonical(data) === lastSynced.current) return;
    setStatus((s) => (s === 'offline' || s === 'signed-out' ? s : 'saving'));
    const id = setTimeout(async () => {
      try {
        settled(adopt(await remote.put(dataRef.current)));
      } catch (e) {
        setStatus(failed(e));
      }
    }, SAVE_DELAY_MS);
    return () => clearTimeout(id);
  }, [data, ready, adopt]);

  return [data, setData, { status, ready, lastSyncedAt, choice, resolveChoice }];
}
