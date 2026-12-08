import { useEffect, useState } from 'react';

// Ids are stored in saved cards, so they never change; only titles do ("ideas" is shown as Queue).
export const COLUMNS = [
  { id: 'ideas', title: 'Queue', emoji: '📋' },
  { id: 'applied', title: 'Applied', emoji: '📨' },
  { id: 'interviewing', title: 'Interviewing', emoji: '🎙️' },
  { id: 'follow-up', title: 'Follow-up', emoji: '🔁' },
  { id: 'deadlines', title: 'Deadlines', emoji: '⏳' },
  { id: 'offers', title: 'Offers/Closed', emoji: '🏁' },
];

export const TYPES = {
  job: { label: 'Job', icon: '💼' },
  project: { label: 'Project', icon: '🛠️' },
  call: { label: 'Call', icon: '📞' },
  other: { label: 'Other', icon: '📌' },
};

const HOUR = 36e5;
const DAY = 24 * HOUR;

export const uid = () =>
  crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);

/* ---------- persistence ---------- */

export function usePersistentState(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch {
      /* corrupted storage: fall through to initial */
    }
    return typeof initial === 'function' ? initial() : initial;
  });

  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);

  return [value, setValue];
}

/** Re-renders on an interval so time-based visuals (aging) stay current. */
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/* ---------- dates ---------- */

export function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatAge(ms) {
  if (ms < HOUR) return 'just now';
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h`;
  if (ms < 14 * DAY) return `${Math.floor(ms / DAY)}d`;
  return `${Math.floor(ms / (7 * DAY))}w`;
}

export function formatDue(dateStr, now) {
  // dateStr is YYYY-MM-DD from <input type="date">; compare by local calendar day
  const [y, m, d] = dateStr.split('-').map(Number);
  const due = new Date(y, m - 1, d);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((due - today) / DAY);
  if (diff === 0) return 'due today';
  if (diff === 1) return 'due tomorrow';
  if (diff > 1) return `due in ${diff}d`;
  return `date passed ${-diff}d ago`;
}

export function formatTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/* ---------- gamification ---------- */

/** Base points, +5 for deadline items, +1 per day the card sat untouched (max 10). */
export function scoreFor(card, now) {
  const base = 10;
  const deadline = card.column === 'deadlines' ? 5 : 0;
  const age = Math.min(10, Math.floor((now - card.lastTouched) / DAY));
  return { total: base + deadline + age, base, deadline, age };
}

/**
 * Points for real progress, on top of ✓ Done. Each step pays once per card ("followed" once per day),
 * so moving a card back and forth doesn't farm points.
 */
export const PROGRESS = {
  ideas: { points: 10, label: 'Queued' },
  applied: { points: 20, label: 'Applied' },
  interviewing: { points: 30, label: 'Interviewing' },
  offers: { points: 10, label: 'Closed the loop' },
  followed: { points: 10, label: 'Followed up' },
};

export function progressKey(cardId, kind, now) {
  return kind === 'followed' ? `${cardId}:followed:${dayKey(now)}` : `${cardId}:${kind}`;
}

/** Each level needs 25 more points than the previous one (50, 75, 100, ...). */
export function levelInfo(points) {
  let level = 1;
  let need = 50;
  let into = points;
  while (into >= need) {
    into -= need;
    level += 1;
    need += 25;
  }
  return { level, into, need, pct: into / need };
}

/** Consecutive days with ≥1 completion, ending today (or yesterday if nothing yet today). */
export function computeStreak(completed, now) {
  const days = new Set(completed.map((c) => dayKey(c.completedAt)));
  const cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0); // noon avoids DST edge cases when stepping back days
  const doneToday = days.has(dayKey(cursor));
  if (!doneToday) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(dayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return { streak, doneToday };
}

/* ---------- aging ---------- */

/** Days untouched before a card reaches its most energetic look. */
export const FULL_ENERGY_DAYS = 10;

export function ageEnergy(card, now) {
  const days = (now - card.lastTouched) / DAY;
  return Math.max(0, Math.min(1, days / FULL_ENERGY_DAYS));
}

export function ageTier(energy) {
  if (energy < 0.08) return 'fresh';
  if (energy < 0.35) return 'calm';
  if (energy < 0.7) return 'lively';
  return 'radiant';
}

/** CSS variables driving the glow: cool cyan → violet, slow breath → quick pulse. Never red. */
export function ageStyle(energy) {
  return {
    '--age': energy.toFixed(3),
    '--age-hue': Math.round(185 + energy * 95),
    '--glow-a': (0.1 + energy * 0.5).toFixed(2),
    '--glow-r': `${Math.round(4 + energy * 18)}px`,
    '--pulse-speed': `${(7 - energy * 5.2).toFixed(2)}s`,
    '--shimmer-speed': `${(10 - energy * 6.5).toFixed(2)}s`,
  };
}

/* ---------- seed data ---------- */

/** A fresh install starts empty (the old demo cards were removed at the user's request). */
export function seedData() {
  return { cards: [], completed: [], progress: [], demoRemoved: true };
}

/** The demo cards earlier versions seeded. Only removed when they have no link (never a real job). */
export const DEMO_TITLES = new Set([
  'Build a CLI habit tracker',
  'Write blog post on what I learned this month',
  'Frontend Engineer @ Example Co',
  'Product Engineer @ Example Co',
  'Recruiter screen — Example Co',
  'Thank-you note to Example Co panel',
  'Portfolio refresh',
]);
