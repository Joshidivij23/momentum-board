/**
 * Example cards for the public build. They are never saved: they are only what the board shows while the
 * board state has nothing in it. The first real add or import fills the state, so they disappear and can
 * never be exported, synced or merged. Fake data only ("Example Co").
 *
 * Plain ESM (its imports are plain too) so Node tests can load it directly.
 */
import { HOME_ZONE, addDays, dateIn } from './deadlines.js';
import { hasBoardData } from './syncMerge.js';

const HOUR = 36e5;
const DAY = 24 * HOUR;
export const DEMO_PREFIX = 'demo-';

/** True for a demo card, or a demo card's id. */
export const isDemo = (cardOrId) => String((cardOrId && typeof cardOrId === 'object' ? cardOrId.id : cardOrId) ?? '').startsWith(DEMO_PREFIX);

export function demoCards(now = Date.now()) {
  const day = (n) => addDays(dateIn(now, HOME_ZONE), n); // n days from today
  // A made-up match score (1-5) and company, shown like a real role's.
  const role = (title, score) => ({ co: { title, company: 'Example Co', score, flags: [] } });
  const card = (n, column, type, title, notes, ageDays, extra) => ({
    id: `${DEMO_PREFIX}${n}`,
    column,
    type,
    title,
    notes,
    dueDate: '',
    createdAt: now - ageDays * DAY,
    lastTouched: now - ageDays * DAY,
    demo: true,
    ...extra,
  });
  return [
    card(1, 'ideas', 'job', 'Software Intern @ Example Co', 'Example card: add your own to replace these.', 1, {
      ...role('Software Intern', 4.6),
      dueDate: day(2),
    }),
    card(2, 'ideas', 'project', 'Portfolio refresh', 'Example card.', 6),
    card(3, 'applied', 'job', 'Data Analyst Intern @ Example Co', 'Example card.', 1, {
      ...role('Data Analyst Intern', 4.1),
      appliedAt: day(-1),
    }),
    card(4, 'interviewing', 'call', 'Recruiter call — Example Co', 'Example card.', 2),
    card(5, 'follow-up', 'other', 'Thank-you note to Example Co', 'Example card.', 9),
    card(6, 'ideas', 'job', 'Embedded Engineer @ Example Co', 'Example card.', 2, role('Embedded Engineer', 4.3)),
    card(7, 'ideas', 'job', 'QA Engineer @ Example Co', 'Example card.', 4, role('QA Engineer', 3.4)),
    card(8, 'deadlines', 'project', 'Finish coding assessment', 'Example card.', 1, { dueDate: day(1) }),
    card(9, 'deadlines', 'other', 'Career fair sign-up', 'Example card.', 2, { dueDate: day(4) }),
  ];
}

/** Demo cards show only when the board has nothing of its own. */
export const showDemo = (state, enabled = true) => enabled && !hasBoardData(state);

/** The cards to draw: the board's own, or the examples while it is empty. Never written back to state. */
export const visibleCards = (state, { enabled = true, now = Date.now() } = {}) =>
  showDemo(state, enabled) ? demoCards(now) : state?.cards ?? [];
