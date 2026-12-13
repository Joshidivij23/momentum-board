import { useCallback, useEffect, useState } from 'react';
import { dayKey, uid } from './lib.js';
import { computeFreshness, flagsFromText } from './postingRules.js';
import { flagsFromMatch, scoreJd } from './jdScore.js';
import { config, keywordRe } from './config.js';
import { DEMO_PROFILE } from './demo.js';

/* global __PUBLIC__ */
// Public build (GitHub Pages): no career-ops feed at all, only the postings you add yourself.
const IS_PUBLIC = typeof __PUBLIC__ !== 'undefined' && __PUBLIC__;

export const CO_FEED_URL = '/career-ops-feed.json'; // written by `npm run sync` (scripts/sync-career-ops.mjs)

/** Board column for a career-ops status. Pending and skipped roles stay in the trays below the board. */
const COLUMN_FOR = { evaluated: 'ideas', applied: 'applied' };

/** Must match urlKey() in scripts/sync-career-ops.mjs. */
export function urlKey(raw) {
  try {
    const u = new URL(String(raw).trim());
    const params = [...u.searchParams].filter(([k]) => !/^utm_|^ref$|^source$/i.test(k)).sort();
    const q = params.length ? '?' + params.map(([k, v]) => `${k}=${v}`).join('&') : '';
    const hash = /\d/.test(u.hash) ? u.hash : '';
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${q}${hash}`;
  } catch {
    return String(raw).trim().toLowerCase();
  }
}

/* ---------- your profile (feed.profile, for the JD match score) ---------- */

const PROFILE_KEY = 'momentum-board/profile'; // last profile seen, so scores still work offline
// The public build has no sync, so it scores against a made-up sample candidate (src/demo.js) instead.
let profile =
  (() => {
    try {
      return JSON.parse(localStorage.getItem(PROFILE_KEY)) ?? null;
    } catch {
      return null;
    }
  })() ?? (IS_PUBLIC ? DEMO_PROFILE : null);
export const getProfile = () => profile;
/** True while scores use the sample candidate (public build), so the UI can say so. */
export const isSampleProfile = () => !!profile?.sample;
function setProfile(p) {
  if (!p) return;
  profile = p;
  matchCache.clear();
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
  } catch {
    /* storage blocked: keep it in memory */
  }
}

const matchCache = new Map();
// Sorting calls matchOf for every comparison; this skips rebuilding the (long) text key for a job object
// already scored against the current profile.
const matchByJob = new WeakMap();
/** JD match for a posting with a pasted description (null without one). Cached per description. */
export function matchOf(job) {
  if (!job?.description || !profile) return null;
  const hit = matchByJob.get(job);
  if (hit?.profile === profile) return hit.match;
  const key = [job.title, job.location ?? '', job.description].join('|');
  if (!matchCache.has(key) || matchCache.get(key).profile !== profile) {
    if (matchCache.size > 300) matchCache.clear();
    matchCache.set(key, { profile, match: scoreJd(job.description, job, profile) });
  }
  const { match } = matchCache.get(key);
  matchByJob.set(job, { profile, match });
  return match;
}

/** Scraped titles sometimes keep markdown escapes ("\[Summer 2027\]"); show them plain. */
export const cleanTitle = (t) => (typeof t === 'string' ? t.replace(/\\([[\]()*_#])/g, '$1').trim() : t);

/**
 * Career-ops postings whose description the sync fetched also get the warnings found in it
 * (export control, no sponsorship, years, graduation), next to the ones career-ops already raised.
 */
function withJdFlags(feed) {
  return {
    ...feed,
    jobs: feed.jobs.map((raw) => {
      const j = raw.title === cleanTitle(raw.title) ? raw : { ...raw, title: cleanTitle(raw.title) };
      const m = j.description && matchOf(j);
      if (!m) return j;
      const have = new Set(j.flags.map((f) => f.id));
      const extra = flagsFromMatch(m).filter((f) => !have.has(f.id));
      return extra.length ? { ...j, flags: [...j.flags, ...extra] } : j;
    }),
  };
}

const FEED_CHECK_MS = 5 * 60 * 1000;

const NO_FEED = { feed: { jobs: [], generatedAt: new Date(0).toISOString(), answers: null, local: true }, error: false, refresh: null, checking: false, checkedAt: null };
const useNoFeed = () => NO_FEED;

export const useCareerOpsFeed = IS_PUBLIC ? useNoFeed : useFeedFile;

/** Loads the feed on open, when the tab becomes visible again, every 5 minutes while visible, and on refresh(). */
function useFeedFile() {
  const [feed, setFeed] = useState(null);
  const [error, setError] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkedAt, setCheckedAt] = useState(null);

  const load = useCallback(async () => {
    setChecking(true);
    try {
      const res = await fetch(CO_FEED_URL, { cache: 'no-store' });
      if (!res.ok) throw new Error(res.statusText);
      const data = await res.json();
      if (!Array.isArray(data?.jobs)) throw new Error('bad feed');
      setProfile(data.profile);
      // Same sync as before: keep the current object so nothing re-renders or re-scores.
      setFeed((old) => (old && old.generatedAt === data.generatedAt ? old : withJdFlags(data)));
      setError(false);
    } catch {
      setError(true);
    } finally {
      setChecking(false);
      setCheckedAt(Date.now());
    }
  }, []);

  useEffect(() => {
    load();
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), FEED_CHECK_MS);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [load]);

  return { feed, error, refresh: load, checking, checkedAt };
}

/** The career-ops facts a card carries. Refreshed on every sync; never touches column, title or notes. */
function snapshot(job) {
  const { key: _k, url: _u, location: _l, ...rest } = job;
  return rest;
}

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Fold the feed into board state without losing anything the user did:
 * - cards already on the board (or completed) get fresh career-ops facts but keep their column;
 * - a job-bot card with the same URL is upgraded in place instead of duplicated;
 * - new evaluated/applied roles are added once; `coSeen` remembers them so a deleted card stays deleted.
 * Returns the same object when nothing changed.
 */
export function mergeCareerOps(d, feed) {
  const byKey = new Map(feed.jobs.map((j) => [j.key, j]));
  const seen = { ...(d.coSeen ?? {}) };
  let changed = false;

  const refresh = (c) => {
    const key = c.coKey ?? (c.url ? urlKey(c.url) : null);
    const job = key && byKey.get(key);
    if (!job) return c;
    seen[job.key] = true;
    const co = snapshot(job);
    if (c.coKey === job.key && sameJson(c.co, co)) return c;
    changed = true;
    return { ...c, coKey: job.key, jobId: c.jobId ?? `co:${job.key}`, url: c.url ?? job.url, co };
  };
  const cards = d.cards.map(refresh);
  const completed = d.completed.map(refresh);

  const now = Date.now();
  const fresh = feed.jobs
    .filter((j) => COLUMN_FOR[j.status] && !seen[j.key])
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .map((j) => {
      seen[j.key] = true;
      return cardFromJob(j, COLUMN_FOR[j.status], now);
    });

  if (!changed && fresh.length === 0 && sameJson(seen, d.coSeen ?? {})) return d;
  return { ...d, cards: [...cards, ...fresh], completed, coSeen: seen };
}

/** A board card for a career-ops role (also used to move a Postings row onto the board by hand). */
export function cardFromJob(j, column, now = Date.now()) {
  return {
    id: uid(),
    column,
    type: 'job',
    title: j.company ? `${j.title} @ ${j.company}` : j.title,
    notes: j.location ?? '',
    dueDate: '',
    url: j.url,
    jobId: `co:${j.key}`,
    coKey: j.key,
    co: snapshot(j),
    createdAt: now,
    lastTouched: now,
  };
}

export const todayKey = () => dayKey(Date.now());

/* ---------- postings you add yourself ---------- */

/** Best guess at the company from common job-board links (greenhouse, lever, ashby, workday, breezy…). */
export function companyFromUrl(raw) {
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const parts = u.pathname.split('/').filter(Boolean);
    let slug = null;
    if (/(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|recruitee\.com)$/.test(host)) {
      // boards.greenhouse.io/<company>/jobs/…, job-boards.greenhouse.io/embed/job_app?for=<company>
      slug = parts[0] === 'embed' ? u.searchParams.get('for') : parts[0];
    } else if (/(myworkdayjobs\.com|breezy\.hr|bamboohr\.com|teamtailor\.com)$/.test(host)) slug = host.split('.')[0];
    if (!slug || /^(jobs|careers|boards|job-boards|apply|en|en-us)$/i.test(slug)) return '';
    return slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  } catch {
    return '';
  }
}

const MAX_DESCRIPTION = 30_000;

/**
 * A posting from the "Add a posting" form, in the same shape as a career-ops feed job so Postings,
 * Home, sorting, flags and the apply panel treat it the same. The description is kept so the JD match
 * can be worked out again when your CV changes. `prev` keeps the added date when editing.
 */
export function myPostingFrom({ url, title, company, location, postedAt, description }, now = Date.now(), prev = null) {
  const text = description.trim().slice(0, MAX_DESCRIPTION);
  const posting = {
    key: urlKey(url),
    url: url.trim(),
    title: title.trim(),
    company: company.trim(),
    location: location.trim(),
    source: 'you',
    sourceLabel: 'Added by you',
    score: null,
    status: 'pending',
    postedAt: postedAt || null,
    addedOn: prev?.addedOn ?? dayKey(now),
    addedAt: prev?.addedAt ?? now,
    description: text,
    flags: flagsFromText(text),
    checkedText: !!text,
    hardReject: null,
    cvFile: null,
  };
  const m = matchOf(posting);
  if (m) posting.flags = flagsFromMatch(m);
  return posting;
}

/**
 * The career-ops feed plus your own postings. Career-ops wins when both have the same link (its real
 * score and CV replace the estimate). Freshness is worked out today, so "Added 3 days" stays true.
 */
export function withMyPostings(feed, mine = []) {
  if (!mine.length) return feed;
  const today = dayKey(Date.now());
  const have = new Set((feed?.jobs ?? []).map((j) => j.key));
  const extra = mine
    .filter((p) => !have.has(p.key))
    .map((p) => {
      const f = computeFreshness(p.postedAt, p.addedOn, today);
      // No description pasted: use the one the sync fetched from the link, if any.
      const withText = p.description ? p : { ...p, description: feed?.myDescriptions?.[p.key] ?? '', fetchedDescription: !!feed?.myDescriptions?.[p.key] };
      const m = matchOf(withText);
      return { ...withText, flags: m ? flagsFromMatch(m) : p.flags, freshness: { ...f, label: f.label.replace('first seen', 'added') } };
    });
  return {
    answers: null,
    ...feed,
    generatedAt: feed?.generatedAt ?? new Date().toISOString(),
    jobs: [...(feed?.jobs ?? []), ...extra],
  };
}

export const formatDay = (ymd) =>
  new Date(`${ymd}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });

export function freshnessTitle(f) {
  if (!f) return '';
  const bits = [];
  if (f.postedAt) bits.push(`posted ${f.postedAt}`);
  if (f.firstSeen) bits.push(`first seen ${f.firstSeen}`);
  if (f.bandLabel) bits.push(`band ${f.band} (${f.bandLabel})`);
  return bits.join(' · ') || 'Posting date unknown';
}

/* ---------- fit + flags (shared by Postings, cards, Home and the apply panel) ---------- */

/** Real blockers get the red chip; everything else (e.g. graduation window) stays neutral. */
const BLOCKER_FLAGS = new Set(['export-control', 'no-sponsorship', 'years']);
export const isBlocker = (flag) => BLOCKER_FLAGS.has(flag.id);

// Title keywords from your settings (momentum.config.json keywords.title*); the graduation year counts as early-career.
const TITLE_STRONG = keywordRe('titleStrong');
const TITLE_RELATED = keywordRe('titleRelated');
const TITLE_EARLY = new RegExp(`intern|co-?op|new grad|university grad|early career|entry[- ]level|student|${config.graduation.slice(0, 4)}`);

/**
 * Rough 0–5 fit from the job title alone, for postings career-ops hasn't scored yet.
 * Shown as "~3.7 est." so it never passes for a career-ops score.
 */
export function estimateFit(title = '') {
  const t = title.toLowerCase();
  let s = 2.5;
  if (TITLE_STRONG.test(t)) s += 1.2;
  else if (TITLE_RELATED.test(t)) s += 0.6;
  if (TITLE_EARLY.test(t)) s += 0.8;
  if (/\b(senior|sr\.?|staff|principal|principle|lead|manager|director|head of|architect)\b/.test(t)) s -= 1.5;
  if (/\bph\.?d\b|research scientist/.test(t)) s -= 1.2;
  if (/operator|technician|marketing|sales|recruit|field application|hiring event|test driver/.test(t)) s -= 1.8;
  if (/\b(iii|iv)\b/.test(t)) s -= 0.8;
  else if (/\bii\b/.test(t)) s -= 0.3;
  return Math.round(Math.max(0, Math.min(5, s)) * 10) / 10;
}

/** The career-ops score when there is one, otherwise the title estimate. */
/**
 * Best score available: a career-ops evaluation, then the JD match from the full description (pasted
 * by you or fetched by the sync), then career-ops' quick pre-screen rank, then the title estimate.
 */
export function fitOf(job) {
  if (job?.score != null && job.scoreKind !== 'pre-screen') return { score: job.score, est: false, kind: 'career-ops' };
  const match = matchOf(job);
  if (match) return { score: match.score, est: false, kind: 'jd', match };
  if (job?.score != null) return { score: job.score, est: false, kind: 'career-ops' };
  return { score: estimateFit(job?.title ?? ''), est: true, kind: 'title' };
}
