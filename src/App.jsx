import { useCallback, useEffect, useRef, useState } from 'react';
import {
  COLUMNS,
  DEMO_TITLES,
  PROGRESS,
  computeStreak,
  dayKey,
  levelInfo,
  progressKey,
  scoreFor,
  seedData,
  uid,
  useNow,
} from './lib.js';
import { removeLocal, useBoardState, writeLocalOnce } from './storage.js';
import { resumeSignIn } from './cloud.js';
import SignIn from './components/SignIn.jsx';
import { SyncChoice } from './components/SyncUi.jsx';
import Header, { Stats } from './components/Header.jsx';
import Hero, { PageHero } from './components/Hero.jsx';
import Column from './components/Column.jsx';
import MomentumLog from './components/MomentumLog.jsx';
import CardModal from './components/CardModal.jsx';
import Burst from './components/Burst.jsx';
import { burstY } from './burstSpot.js';
import ApplyPanel from './components/ApplyPanel.jsx';
import CareerOpsList from './components/CareerOpsTrays.jsx';
import Sidebar from './components/Sidebar.jsx';
import PhoneNav from './components/PhoneNav.jsx';
import HomePage from './components/HomePage.jsx';
import { PAGES, usePage } from './pages.js';
import {
  cardFromJob,
  fitOf,
  mergeCareerOps,
  todayKey as todayYmd,
  urlKey,
  useCareerOpsFeed,
  withMyPostings,
} from './careerOps.js';
import { usePrefs } from './prefs.js';
import Icon from './components/Icon.jsx';
import DeadlinePlanner from './components/DeadlinePlanner.jsx';
import { downloadFile, occurrences } from './deadlines.js';
import BoardImport from './components/BoardImport.jsx';
import {
  MAX_IMPORT_BYTES,
  PRE_IMPORT_PREFIX,
  buildExport,
  exportFileName,
  previewImport,
  prunePreImport,
  readImport,
} from './boardBackup.js';
import { demoCards, demoPostings, isDemo as isDemoCard, showDemo } from './demo.js';
import { registerServiceWorker } from './pwa.js';

const BACKUP_KEY = 'momentum-board/v1-backup-2026-10-30'; // full copy taken once, before the demo cards were removed
const COMPLETE_ANIM_MS = 450;
const TOAST_OUT_MS = 160; // matches the phone toast-out animation in styles.css
const SPOTLIGHT_MS = 10_000;
const SHORTCUTS =
  '⌨ j/k next/previous · o open · a mark applied · q add to Queue (Postings) · s skip · n next action · d done · e edit · 1–6 move to Queue…Offers';

/**
 * The Job Bot dashboard (../job-bot/dashboard) sends a job over as ?add=<card JSON>.
 * Read it once per page load and strip it from the URL so a refresh doesn't re-add it.
 */
function takeHandoff() {
  const raw = new URLSearchParams(window.location.search).get('add');
  if (raw === null) return null;
  window.history.replaceState(null, '', window.location.pathname + window.location.hash);
  try {
    const card = JSON.parse(raw);
    return typeof card?.title === 'string' && card.title ? card : null;
  } catch {
    return null;
  }
}
/* global __PUBLIC__ */
// The public build (GitHub Pages) takes no hand-off: Job Bot only runs on this PC.
const handoff = __PUBLIC__ ? null : takeHandoff();

/** "Role @ Company" -> "Role" for short messages. */
const splitRole = (title) => {
  const at = title.lastIndexOf(' @ ');
  return at > 0 ? title.slice(0, at) : title;
};

export default function App() {
  const [data, setData, sync] = useBoardState(seedData);
  const { cards, completed } = data;
  const progress = data.progress ?? []; // points for real steps (queued, applied, interviewing...), see PROGRESS
  const now = useNow(60_000);
  // Public build: Example Co cards are drawn while the board is empty. They are never saved (src/demo.js), so the
  // first real add or import makes them disappear and export/merge never sees them.
  const demoOn = __PUBLIC__ && showDemo(data);
  const shownCards = demoOn ? demoCards(now) : cards;

  const [editing, setEditing] = useState(null); // { card } | { column } | null
  const [applyingId, setApplyingId] = useState(null);
  const { feed: careerOpsFeed, error: coError, refresh: refreshFeed, checking: feedChecking } = useCareerOpsFeed();
  // Career-ops postings plus the ones you added yourself (data.myPostings, synced like cards).
  const myPostings = data.myPostings ?? [];
  // While the public board is empty it also lists example postings (never saved), each with a JD match to open.
  const coFeed = withMyPostings(careerOpsFeed, demoOn ? demoPostings(now) : myPostings);
  const { prefs, toggleMotion, setPref } = usePrefs();
  const [page, go] = usePage();
  const pageDef = PAGES.find((p) => p.id === page);
  const [spotlightId, setSpotlightId] = useState(null);
  const [completingIds, setCompletingIds] = useState([]);
  const [bursts, setBursts] = useState([]);
  const [bumpKey, setBumpKey] = useState(0);
  const [toast, setToast] = useState(null);
  const [draggingId, setDraggingId] = useState(null);
  const [dropHint, setDropHint] = useState(null); // { column, beforeId }
  const spotlightTimer = useRef();
  const toastTimer = useRef();

  const scored = [...completed, ...progress];
  const points = scored.reduce((sum, c) => sum + c.points, 0);
  const level = levelInfo(points);
  const { streak, doneToday } = computeStreak(scored, now);
  const todayKey = dayKey(now);
  const today = scored
    .filter((c) => dayKey(c.completedAt) === todayKey)
    .sort((a, b) => b.completedAt - a.completedAt);

  // `action` adds one button to the toast (e.g. Undo) and keeps it up a little longer.
  const showToast = useCallback((message, action) => {
    clearTimeout(toastTimer.current);
    setToast({ message, action, id: uid() });
    // Phones: the frosted pill hides after 5 s and slides out (TOAST_OUT_MS); desktop keeps its timing.
    const phone = window.matchMedia('(max-width: 639px)').matches;
    const hide = () => {
      if (!phone) return setToast(null);
      setToast((t) => t && { ...t, leaving: true });
      toastTimer.current = setTimeout(() => setToast(null), TOAST_OUT_MS);
    };
    toastTimer.current = setTimeout(hide, phone ? 5000 : action ? 7000 : 3200);
  }, []);

  // Public build: offline support; a new version waits until you tap Reload (src/pwa.js).
  useEffect(() => {
    if (!__PUBLIC__) return;
    registerServiceWorker((apply) => showToast('A new version is ready.', { label: 'Reload', icon: 'refresh', run: apply }));
  }, [showToast]);

  // Opened from a sign-in email: finish signing in.
  useEffect(() => {
    resumeSignIn().then((problem) => problem && showToast(problem));
  }, [showToast]);

  /* ---------- progress points ---------- */

  // Pays PROGRESS[kind] once per card (once per day for "followed"), on top of ✓ Done.
  const awarded = (card, kind, at) => progress.some((p) => p.key === progressKey(card.id, kind, at));
  const addProgress = (d, card, kind, at) => {
    const key = progressKey(card.id, kind, at);
    if ((d.progress ?? []).some((p) => p.key === key)) return d;
    const entry = {
      entryId: uid(),
      key,
      progress: true,
      cardId: card.id,
      title: card.title,
      type: card.type,
      column: kind,
      completedAt: at,
      points: PROGRESS[kind].points,
    };
    return { ...d, progress: [...(d.progress ?? []), entry] };
  };
  const award = (card, kind, message) => {
    const at = Date.now();
    if (!PROGRESS[kind] || awarded(card, kind, at)) {
      if (message) showToast(message);
      return;
    }
    const pts = PROGRESS[kind].points;
    setData((d) => addProgress(d, card, kind, at));
    setBumpKey((k) => k + 1);
    const head = `+${pts} pts · ${PROGRESS[kind].label}`;
    const after = levelInfo(points + pts).level;
    if (after > level.level) showToast(`🎉 ${head}. Level up! You're now level ${after}`);
    else showToast(message ? `⚡ ${head}. ${message}` : `⚡ ${head}`);
  };

  /* ---------- card CRUD ---------- */

  const saveCard = (card) => {
    const prev = card.id && cards.find((c) => c.id === card.id);
    const at = Date.now();
    const saved = prev ? { ...card, lastTouched: at } : { ...card, id: uid(), createdAt: at, lastTouched: at };
    if (saved.column === 'applied' && saved.type === 'job' && !saved.appliedAt) saved.appliedAt = todayYmd();
    setData((d) => ({
      ...d,
      cards: prev ? d.cards.map((c) => (c.id === saved.id ? saved : c)) : [...d.cards, saved],
    }));
    setEditing(null);
    if (saved.column !== prev?.column && saved.column !== 'ideas') award(saved, saved.column);
  };

  // Deletes right away with an Undo in the toast (re-adding a card clears its sync tombstone).
  const deleteCard = (id) => {
    const index = cards.findIndex((c) => c.id === id);
    const card = cards[index];
    if (!card) return;
    setData((d) => ({ ...d, cards: d.cards.filter((c) => c.id !== id) }));
    if (spotlightId === id) setSpotlightId(null);
    showToast(`Deleted: ${splitRole(card.title)}`, {
      label: 'Undo',
      run: () =>
        setData((d) => {
          if (d.cards.some((c) => c.id === id)) return d;
          const next = [...d.cards];
          next.splice(Math.min(index, next.length), 0, card);
          return { ...d, cards: next };
        }),
    });
  };

  const moveCard = (id, column, beforeId) => {
    const current = cards.find((c) => c.id === id);
    if (current && current.column !== column && column !== 'ideas') {
      award(current, column, column === 'applied' && current.co ? 'Also update the career-ops tracker yourself.' : undefined);
    }
    setData((d) => {
      const card = d.cards.find((c) => c.id === id);
      if (!card) return d;
      const moved = { ...card, column, lastTouched: Date.now() };
      if (column === 'applied' && card.type === 'job' && !card.appliedAt) moved.appliedAt = todayYmd();
      if (beforeId === id) {
        return { ...d, cards: d.cards.map((c) => (c.id === id ? moved : c)) };
      }
      const rest = d.cards.filter((c) => c.id !== id);
      const idx = beforeId ? rest.findIndex((c) => c.id === beforeId) : -1;
      if (idx === -1) rest.push(moved);
      else rest.splice(idx, 0, moved);
      return { ...d, cards: rest };
    });
  };

  /* ---------- completion + gamification ---------- */

  // `undo` (phone swipe and the phone "Mark done" button): the toast gets an Undo for this completion.
  // `instant` (swipe): the card has already slid off, so there's no finishing animation to wait for.
  const completeCard = (id, rect, { undo = false, instant = false } = {}) => {
    const card = cards.find((c) => c.id === id);
    if (!card || completingIds.includes(id)) return;
    const entryId = uid();
    const completedAt = Date.now();
    const score = scoreFor(card, completedAt);
    const before = levelInfo(points).level;
    const after = levelInfo(points + score.total).level;

    setCompletingIds((ids) => [...ids, id]);
    if (rect) {
      // Kept above the toast that follows, so the points are never hidden behind it.
      const phone = window.matchMedia('(max-width: 639px)').matches;
      const y = burstY(rect.top + rect.height / 2, window.innerHeight, phone);
      const burst = { id: uid(), x: rect.left + rect.width / 2, y, score };
      setBursts((b) => [...b, burst]);
      setTimeout(() => setBursts((b) => b.filter((x) => x.id !== burst.id)), 1400);
    }
    if (spotlightId === id) setSpotlightId(null);

    setTimeout(() => {
      setData((d) => ({
        ...d,
        cards: d.cards.filter((c) => c.id !== id),
        completed: [...d.completed, { ...card, entryId, completedAt, points: score.total, score }],
      }));
      setCompletingIds((ids) => ids.filter((x) => x !== id));
      setBumpKey((k) => k + 1);
      const message =
        after > before
          ? `🎉 Level up! You're now level ${after}`
          : !doneToday
            ? `🔥 Streak kept alive — ${streak + 1} day${streak + 1 === 1 ? '' : 's'}!`
            : null;
      if (undo) showToast(message ?? `✓ Done · +${score.total} pts`, { label: 'Undo', run: () => undoCompletion(entryId) });
      else if (message) showToast(message);
    }, instant ? 0 : COMPLETE_ANIM_MS);
  };

  // Phone swipe-left: the PC's `s` key (move to Offers/Closed), plus an Undo that also takes back its points.
  const closeCard = (id) => {
    const card = cards.find((c) => c.id === id);
    if (!card || card.column === 'offers') return;
    const key = progressKey(card.id, 'offers', Date.now());
    const paid = progress.some((p) => p.key === key);
    moveCard(id, 'offers', id);
    showToast(`Moved to Closed: ${splitRole(card.title)}${paid ? '' : ` · +${PROGRESS.offers.points} pts`}`, {
      label: 'Undo',
      run: () =>
        setData((d) => ({
          ...d,
          cards: d.cards.map((c) => (c.id === id ? { ...c, column: card.column, lastTouched: card.lastTouched } : c)),
          progress: paid ? d.progress : (d.progress ?? []).filter((p) => p.key !== key),
        })),
    });
  };

  const undoCompletion = (entryId) => {
    if (progress.some((p) => p.entryId === entryId)) {
      // A progress entry only takes the points back; the card stays where it is.
      setData((d) => ({ ...d, progress: (d.progress ?? []).filter((p) => p.entryId !== entryId) }));
      return;
    }
    setData((d) => {
      const entry = d.completed.find((c) => c.entryId === entryId);
      if (!entry) return d;
      const { entryId: _e, completedAt: _c, points: _p, score: _s, ...card } = entry;
      return {
        ...d,
        cards: [card, ...d.cards],
        completed: d.completed.filter((c) => c.entryId !== entryId),
      };
    });
  };

  /* ---------- one-time cleanup: demo cards ---------- */

  // Removes the demo cards the first version seeded (exact titles, and only if they have no link or job id),
  // after saving a full copy of the board under BACKUP_KEY.
  useEffect(() => {
    setData((d) => {
      if (d.demoRemoved) return d;
      if (!writeLocalOnce(BACKUP_KEY, d)) return d; // no backup, no cleanup
      const isDemo = (c) => DEMO_TITLES.has(c.title) && !c.url && !c.jobId && !c.coKey;
      return { ...d, demoRemoved: true, cards: d.cards.filter((c) => !isDemo(c)) };
    });
  }, [setData]);

  /* ---------- job bot hand-off ---------- */

  // Job Bot matches used to live on this board as a "Possible Matches" page; they now live in the
  // Job Bot dashboard. Drop the leftovers once (jobs already queued into real columns stay).
  useEffect(() => {
    setData((d) => {
      if (!d.importedJobIds && !d.matchesMigrated && !d.cards.some((c) => c.column === 'matches')) return d;
      const { importedJobIds: _i, matchesMigrated: _m, ...rest } = d;
      return { ...rest, cards: rest.cards.filter((c) => c.column !== 'matches') };
    });
    removeLocal('momentum-board/page');
  }, [setData]);

  useEffect(() => {
    if (!handoff) return;
    const exists = (d) => handoff.jobId && [...d.cards, ...d.completed].some((c) => c.jobId === handoff.jobId);
    const column = handoff.dueDate ? 'deadlines' : 'ideas';
    setData((d) => {
      if (exists(d)) return d;
      const now = Date.now();
      const card = { ...handoff, id: uid(), type: 'job', column, createdAt: now, lastTouched: now };
      return { ...d, cards: [...d.cards, card] };
    });
    showToast(
      exists(data)
        ? 'Already on your board'
        : `📋 Added to ${COLUMNS.find((c) => c.id === column).title}: ${handoff.title}`
    );
  }, []); // once per page load

  /* ---------- career-ops (one-way: career-ops -> board) ---------- */

  // Waits for the shared board to load first, so a new device doesn't create its own copies of every role.
  useEffect(() => {
    if (careerOpsFeed && sync.ready) setData((d) => mergeCareerOps(d, careerOpsFeed));
  }, [careerOpsFeed, sync.ready, setData]);

  const markApplied = (id) => {
    const card = cards.find((c) => c.id === id);
    if (!card) return;
    setData((d) => ({
      ...d,
      cards: d.cards.map((c) =>
        c.id === id ? { ...c, column: 'applied', appliedAt: c.appliedAt ?? todayYmd(), lastTouched: Date.now() } : c
      ),
    }));
    award(card, 'applied', card.co ? 'Dashboard only: also update the career-ops tracker.' : undefined);
  };

  /** The one "next action" button on each card (see nextAction in Card.jsx). */
  const cardAction = (card, id) => {
    if (id === 'cv') {
      setData((d) => ({ ...d, cards: d.cards.map((c) => (c.id === card.id ? { ...c, cvOpenedAt: Date.now() } : c)) }));
    } else if (id === 'applied') markApplied(card.id);
    else if (id === 'follow-up') moveCard(card.id, 'follow-up', card.id);
    else if (id === 'followed') {
      setData((d) => ({
        ...d,
        cards: d.cards.map((c) => (c.id === card.id ? { ...c, column: 'applied', lastTouched: Date.now() } : c)),
      }));
      award(card, 'followed', 'Back in Applied; the quiet timer restarts.');
    }
  };

  /** Title click: career-ops roles open the assisted-apply panel, everything else the card editor. */
  const openCard = (card) => (card.co ? setApplyingId(card.id) : setEditing({ card }));
  // Example cards can't be opened, moved, done or deleted: they aren't on the board.
  const demoNotice = () => showToast('This is an example. Add your own and the examples go away.');
  const demoGuard = (fn) => (cardOrId, ...rest) => (isDemoCard(cardOrId) ? demoNotice() : fn(cardOrId, ...rest));
  // Example postings are keyed demo-posting-N: queueing or skipping one only explains the examples.
  const demoPostingGuard = (fn) => (job, ...rest) => (isDemoCard(job?.key) ? demoNotice() : fn(job, ...rest));

  // Postings rows aren't cards; this puts one on the board (Queue or Applied). Board only, never career-ops.
  const onBoardKeys = new Set(
    [...cards, ...data.completed].flatMap((c) => [c.coKey, c.url && urlKey(c.url)]).filter(Boolean)
  );
  const addFromFeed = (job, column) => {
    if (onBoardKeys.has(job.key)) return showToast('Already on your board');
    const card = cardFromJob(job, column);
    if (column === 'applied') card.appliedAt = todayYmd();
    setData((d) => ({ ...d, cards: [...d.cards, card], coSeen: { ...(d.coSeen ?? {}), [job.key]: true } }));
    award(card, column, column === 'applied' ? 'Dashboard only: also update the career-ops tracker.' : `Added to Queue: ${job.title}`);
  };

  // "Skip" on a posting hides it from Postings (listed under Skipped, with Restore). Board only, never career-ops.
  const dismissed = data.coDismissed ?? {};
  const skipPosting = (job) => {
    setData((d) => ({ ...d, coDismissed: { ...(d.coDismissed ?? {}), [job.key]: todayYmd() } }));
    showToast(`Skipped: ${job.title}. Restore it from the Skipped page.`);
  };
  const restorePosting = (job) =>
    setData((d) => {
      const { [job.key]: _gone, ...rest } = d.coDismissed ?? {};
      return { ...d, coDismissed: rest };
    });

  // "Add a posting": your own links, kept in the board state (so they sync) until you move or delete them.
  const checkMyPosting = (p, ownKey) => {
    if (p.key === ownKey) return null; // editing, same link
    if (onBoardKeys.has(p.key)) return 'That link is already on your board.';
    const known = careerOpsFeed?.jobs.find((j) => j.key === p.key);
    if (known) return `career-ops already has this one (${known.status === 'skipped' ? 'see Skipped' : 'see Postings'}).`;
    if (myPostings.some((m) => m.key === p.key)) return 'You already added this link.';
    return null;
  };
  const addMyPosting = (p) => {
    setData((d) => ({ ...d, myPostings: [...(d.myPostings ?? []), p] }));
    showToast(`Added to Postings: ${p.title}${p.flags.length ? ` · ⚠ ${p.flags.map((f) => f.label).join(', ')}` : ''}`);
  };
  const saveMyPosting = (key, p) => {
    setData((d) => ({ ...d, myPostings: (d.myPostings ?? []).map((m) => (m.key === key ? p : m)) }));
    showToast(`Saved: ${p.title}`);
  };
  const removeMyPosting = (job) => {
    const original = myPostings.find((m) => m.key === job.key);
    const skippedOn = dismissed[job.key];
    showToast(`Deleted from your postings: ${job.title}`, {
      label: 'Undo',
      run: () =>
        setData((d) => {
          if (!original || (d.myPostings ?? []).some((m) => m.key === job.key)) return d;
          const coDismissed = skippedOn ? { ...(d.coDismissed ?? {}), [job.key]: skippedOn } : d.coDismissed;
          return { ...d, coDismissed, myPostings: [...(d.myPostings ?? []), original] };
        }),
    });
    setData((d) => {
      const { [job.key]: _gone, ...rest } = d.coDismissed ?? {};
      return { ...d, coDismissed: rest, myPostings: (d.myPostings ?? []).filter((m) => m.key !== job.key) };
    });
  };

  /* ---------- deadline planner (Deadlines page; data.deadlines, synced like cards) ---------- */

  const deadlines = data.deadlines ?? [];
  const addDeadlines = (records) =>
    setData((d) => {
      const have = new Set((d.deadlines ?? []).map((x) => x.id));
      return { ...d, deadlines: [...(d.deadlines ?? []), ...records.filter((r) => !have.has(r.id))] };
    });
  const updateDeadline = (id, update) =>
    setData((d) => ({ ...d, deadlines: (d.deadlines ?? []).map((x) => (x.id === id ? update(x) : x)) }));
  const deleteDeadline = (id) => {
    const list = data.deadlines ?? [];
    const index = list.findIndex((x) => x.id === id);
    const item = list[index];
    if (!item) return;
    setData((d) => ({ ...d, deadlines: (d.deadlines ?? []).filter((x) => x.id !== id) }));
    showToast(`Deleted: ${item.title}`, {
      label: 'Undo',
      run: () =>
        setData((d) => {
          if ((d.deadlines ?? []).some((x) => x.id === id)) return d;
          const next = [...(d.deadlines ?? [])];
          next.splice(Math.min(index, next.length), 0, item);
          return { ...d, deadlines: next };
        }),
    });
  };
  // Sidebar count: open planner items due in the next 7 days (or missed), plus the cards in the column.
  const deadlinesSoon = occurrences(deadlines, { now, days: 7, includeDone: false }).length;

  /* ---------- whole-board export / import (header menu → Your data; no server needed) ---------- */

  const [signingIn, setSigningIn] = useState(false);
  const [importing, setImporting] = useState(null); // { name, size, state, exportedAt, dropped } while reviewing

  const exportBoard = () => {
    downloadFile(exportFileName(), JSON.stringify(buildExport(data), null, 2), 'application/json');
    showToast('Board saved as a .json file on this device.');
  };

  const openImport = async (file) => {
    if (file.size > MAX_IMPORT_BYTES) {
      showToast(`Not imported: the file is ${(file.size / 1024 / 1024).toFixed(1)} MB and the limit is 5 MB.`);
      return;
    }
    const read = readImport(await file.text());
    if (read.error) showToast(`Not imported: ${read.error}`);
    else setImporting({ name: file.name, size: file.size, ...read });
  };

  const applyImport = (mode) => {
    const before = data;
    // A copy of the board as it was, kept in this browser (newest 3 only) before anything changes.
    if (!writeLocalOnce(`${PRE_IMPORT_PREFIX}${new Date().toISOString()}`, before)) {
      showToast('Not imported: this browser could not save a backup copy first (storage full?).');
      return;
    }
    try {
      prunePreImport(localStorage);
    } catch {
      /* storage blocked: nothing to prune */
    }
    const fileState = importing.state;
    if (mode === 'merge') {
      // Keeps the file's own updatedAt times and tombstones, so an older file never wins over newer edits.
      setData((d) => previewImport(d, fileState, 'merge').result, { stamp: false });
    } else {
      // Stamped as a new change on purpose: it replaces the server and linked devices on the next sync.
      setData(() => fileState);
    }
    setImporting(null);
    showToast(mode === 'merge' ? 'Board merged from the file.' : 'Board replaced by the file.', {
      label: 'Undo',
      run: () => setData(() => before),
    });
  };

  const clearApplied = (id) => {
    setData((d) => ({
      ...d,
      cards: d.cards.map((c) => {
        if (c.id !== id) return c;
        const { appliedAt: _a, ...rest } = c;
        return rest;
      }),
    }));
  };

  const applying = applyingId && cards.find((c) => c.id === applyingId);

  /* ---------- pages ---------- */

  const feedCount = (status) => {
    if (!coFeed) return null;
    const visible = coFeed.jobs.filter((j) => !onBoardKeys.has(j.key));
    if (status === 'pending') return visible.filter((j) => j.status === 'pending' && !dismissed[j.key]).length;
    return visible.filter((j) => j.status === 'skipped' || (j.status === 'pending' && dismissed[j.key])).length;
  };
  const pageCounts = Object.fromEntries(
    PAGES.map((p) => [
      p.id,
      p.id === 'deadlines'
        ? shownCards.filter((c) => c.column === 'deadlines').length + deadlinesSoon
        : p.column
        ? shownCards.filter((c) => c.column === p.column).length
        : p.feed
          ? feedCount(p.feed)
          : p.id === 'board'
            ? shownCards.length
            : null,
    ])
  );
  const showLog = page === 'home' || page === 'board';
  const logBelow = page === 'board'; // the full board needs the width; the log sits under it

  // Queue page defaults to best match (career-ops score, else the title estimate); "My order" keeps drag order.
  const cardFit = (c) => (c.co ? fitOf(c.co).score : c.score != null ? c.score / 20 : -1);
  const columnCards = (id) => {
    const list = shownCards.filter((c) => c.column === id);
    if (page !== 'queue' || (prefs.queueSort ?? 'best') !== 'best') return list;
    return list.sort((a, b) => cardFit(b) - cardFit(a));
  };

  /* ---------- surprise me ---------- */

  const surpriseMe = () => {
    // On a column page, pick from that column; anywhere else, show the pick on the full board.
    if (!pageDef.column) go('board');
    const pool = cards.filter(
      (c) => !completingIds.includes(c.id) && (!pageDef.column || c.column === pageDef.column)
    );
    if (pool.length === 0) {
      showToast('Nothing pending — enjoy the calm ✨');
      return;
    }
    const choices = pool.length > 1 ? pool.filter((c) => c.id !== spotlightId) : pool;
    const pick = choices[Math.floor(Math.random() * choices.length)];
    setSpotlightId(pick.id);
    clearTimeout(spotlightTimer.current);
    spotlightTimer.current = setTimeout(() => setSpotlightId(null), SPOTLIGHT_MS);
  };

  useEffect(() => {
    if (!spotlightId) return;
    document
      .getElementById(`card-${spotlightId}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
  }, [spotlightId]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') setSpotlightId(null);
      if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select, .modal')) return;
      if (e.key === 'j' || e.key === 'k') {
        // Step through the cards / posting rows on the current page.
        const items = [...document.querySelectorAll('[data-nav]')];
        if (!items.length) return;
        const at = items.indexOf(document.activeElement?.closest?.('[data-nav]'));
        const step = e.key === 'j' ? 1 : -1;
        const next = items[at === -1 ? 0 : Math.max(0, Math.min(items.length - 1, at + step))];
        next.focus();
        next.scrollIntoView({ block: 'nearest' });
        e.preventDefault();
      } else if (e.key === '?') {
        showToast(SHORTCUTS);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(
    () => () => {
      clearTimeout(spotlightTimer.current);
      clearTimeout(toastTimer.current);
    },
    []
  );

  /* ---------- drag and drop ---------- */

  const dragHandlers = {
    draggingId,
    dropHint,
    onDragStart: (id) => {
      setDraggingId(id);
      setSpotlightId((s) => (s === id ? null : s));
    },
    onDragEnd: () => {
      setDraggingId(null);
      setDropHint(null);
    },
    onDragHint: (hint) =>
      setDropHint((h) =>
        h?.column === hint?.column && h?.beforeId === hint?.beforeId ? h : hint
      ),
    onDrop: (id, column, beforeId) => {
      if (id) moveCard(id, column, beforeId);
      setDraggingId(null);
      setDropHint(null);
    },
  };

  const stats = (
    <Stats level={level} points={points} streak={streak} doneToday={doneToday} todayCount={today.length} bumpKey={bumpKey} />
  );
  const addCard = () => setEditing({ column: pageDef.column ?? 'ideas' });

  return (
    <div className="app">
      <Header
        stats={page === 'home' ? null : stats}
        onSurprise={surpriseMe}
        onAdd={addCard}
        prefs={prefs}
        onTheme={(theme) => setPref('theme', theme)}
        onToggleMotion={toggleMotion}
        onHand={(hand) => setPref('menuHand', hand)}
        onExport={exportBoard}
        onImport={openImport}
        onSignIn={() => setSigningIn(true)}
        sync={sync}
      />

      <div className="shell">
        <Sidebar page={page} counts={pageCounts} onGo={go} />
        {/* Under 640px the sidebar is hidden and this floating bubble + wheel takes its place. */}
        <PhoneNav page={page} counts={pageCounts} onGo={go} onAdd={addCard} hand={prefs.menuHand ?? 'right'} />

        <main className={`layout ${showLog && !logBelow ? '' : 'no-log'}`}>
          <div className={`page page-${page}`}>
            {page === 'home' ? <Hero now={now}>{stats}</Hero> : <PageHero page={pageDef} count={pageCounts[page]} />}
            {demoOn && (page === 'home' || page === 'board' || pageDef.column) && (
              <p className="muted page-intro">Example cards. Add your own, or import a board file, and they go away.</p>
            )}

            {/* Phones only (hidden by CSS on wider screens), until dismissed. */}
            {!prefs.swipeHintSeen && shownCards.length > 0 && (page === 'home' || pageDef.column) && (
              <p className="swipe-hint">
                <span>Swipe a card right when it's done, left to move it to Closed.</span>
                <button className="btn" onClick={() => setPref('swipeHintSeen', true)}>
                  Got it
                </button>
              </p>
            )}

            {page === 'home' && (
              <HomePage
                cards={shownCards}
                now={now}
                feed={coFeed}
                onBoard={onBoardKeys}
                dismissed={dismissed}
                onOpen={demoGuard(openCard)}
                onAction={demoGuard(cardAction)}
                onComplete={demoGuard(completeCard)}
                onCloseCard={demoGuard(closeCard)}
                onAdd={demoPostingGuard(addFromFeed)}
                onGo={go}
                deadlines={deadlines}
              />
            )}

            {page === 'deadlines' && (
              <DeadlinePlanner
                deadlines={deadlines}
                cards={shownCards}
                now={now}
                onAdd={addDeadlines}
                onUpdate={updateDeadline}
                onDelete={deleteDeadline}
                onOpenCard={demoGuard(openCard)}
                showToast={showToast}
              />
            )}
            {page === 'deadlines' && <h3 className="dl-board-head">Board cards with a deadline</h3>}

            {pageDef.feed && (
              <CareerOpsList
                feed={coFeed}
                error={coError}
                kind={pageDef.feed}
                onBoard={onBoardKeys}
                dismissed={dismissed}
                onAdd={demoPostingGuard(addFromFeed)}
                onSkip={demoPostingGuard(skipPosting)}
                onRestore={restorePosting}
                onRemove={removeMyPosting}
                addMine={{ onAdd: addMyPosting, onSave: saveMyPosting, check: checkMyPosting }}
                sort={prefs.postingsOrder ?? 'newest'}
                onSort={(v) => setPref('postingsOrder', v)}
                onRefresh={refreshFeed}
                refreshing={feedChecking}
              />
            )}

            {page === 'queue' && (
              <div className="sort-toggle" role="group" aria-label="Sort Queue">
                <span className="muted">Sort:</span>
                <span className="pill-switch">
                  {[
                    ['best', 'Best match'],
                    ['manual', 'My order'],
                  ].map(([v, label]) => (
                    <button
                      key={v}
                      className="btn btn-quiet"
                      aria-pressed={(prefs.queueSort ?? 'best') === v}
                      onClick={() => setPref('queueSort', v)}
                    >
                      {label}
                    </button>
                  ))}
                </span>
              </div>
            )}

            {(page === 'board' || pageDef.column) && (
              <section
                className={`board ${pageDef.column ? 'single' : ''} ${spotlightId ? 'has-spotlight' : ''}`}
              >
                {COLUMNS.filter((col) => !pageDef.column || col.id === pageDef.column).map((col) => (
                  <Column
                    key={col.id}
                    column={col}
                    cards={columnCards(col.id)}
                    now={now}
                    spotlightId={spotlightId}
                    completingIds={completingIds}
                    onAdd={() => setEditing({ column: col.id })}
                    onOpen={demoGuard(openCard)}
                    onEdit={demoGuard((card) => setEditing({ card }))}
                    onDelete={demoGuard(deleteCard)}
                    onComplete={demoGuard(completeCard)}
                    onCloseCard={demoGuard(closeCard)}
                    onMove={demoGuard((id, to) => moveCard(id, to, id))}
                    onAction={demoGuard(cardAction)}
                    onDismissSpotlight={() => setSpotlightId(null)}
                    {...dragHandlers}
                    onDrop={(id, column, beforeId) => {
                      if (!isDemoCard(id)) return dragHandlers.onDrop(id, column, beforeId);
                      dragHandlers.onDragEnd();
                      demoNotice();
                    }}
                  />
                ))}
              </section>
            )}
            {logBelow && <MomentumLog entries={today} totalCompleted={completed.length} onUndo={undoCompletion} />}
          </div>

          {showLog && !logBelow && <MomentumLog entries={today} totalCompleted={completed.length} onUndo={undoCompletion} />}
        </main>
      </div>

      {applying && (
        <ApplyPanel
          card={applying}
          answers={coFeed?.answers}
          onMarkApplied={() => markApplied(applying.id)}
          onClearApplied={() => clearApplied(applying.id)}
          onEdit={() => {
            setEditing({ card: applying });
            setApplyingId(null);
          }}
          onClose={() => setApplyingId(null)}
        />
      )}

      {editing && (
        <CardModal
          card={editing.card}
          defaultColumn={editing.column}
          onSave={saveCard}
          onDone={
            editing.card &&
            (() => {
              setEditing(null);
              completeCard(editing.card.id, null, { undo: true });
            })
          }
          onClose={() => setEditing(null)}
        />
      )}

      {importing && (
        <BoardImport file={importing} current={data} onApply={applyImport} onClose={() => setImporting(null)} />
      )}

      {signingIn && <SignIn onClose={() => setSigningIn(false)} />}

      {sync.choice && <SyncChoice choice={sync.choice} onChoose={sync.resolveChoice} />}

      {bursts.map((b) => (
        <Burst key={b.id} {...b} />
      ))}

      {toast && (
        <div className={`toast${toast.leaving ? ' leaving' : ''}`} key={toast.id} role="status">
          <span>{toast.message}</span>
          {toast.action && (
            <button
              className="toast-action"
              onClick={() => {
                toast.action.run();
                setToast(null);
              }}
            >
              <Icon name={toast.action.icon ?? 'undo'} size={16} />
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
