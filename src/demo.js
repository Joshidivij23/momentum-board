/**
 * Example cards for the public build. They are never saved: they are only what the board shows while the
 * board state has nothing in it. The first real add or import fills the state, so they disappear and can
 * never be exported, synced or merged. Fake data only ("Example Co").
 *
 * Plain ESM (only imports syncMerge.js, also plain) so Node tests can load it directly.
 */
import { hasBoardData } from './syncMerge.js';

const HOUR = 36e5;
const DAY = 24 * HOUR;
export const DEMO_PREFIX = 'demo-';

/** True for a demo card, or a demo card's id. */
export const isDemo = (cardOrId) => String((cardOrId && typeof cardOrId === 'object' ? cardOrId.id : cardOrId) ?? '').startsWith(DEMO_PREFIX);

export function demoCards(now = Date.now()) {
  const card = (n, column, type, title, notes, ageDays) => ({
    id: `${DEMO_PREFIX}${n}`,
    column,
    type,
    title,
    notes,
    dueDate: '',
    createdAt: now - ageDays * DAY,
    lastTouched: now - ageDays * DAY,
    demo: true,
  });
  return [
    card(1, 'ideas', 'job', 'Software Intern @ Example Co', 'Example card: add your own to replace these.', 1),
    card(2, 'ideas', 'project', 'Portfolio refresh', 'Example card.', 6),
    card(3, 'applied', 'job', 'Data Analyst Intern @ Example Co', 'Example card.', 3),
    card(4, 'interviewing', 'call', 'Recruiter call — Example Co', 'Example card.', 2),
    card(5, 'follow-up', 'other', 'Thank-you note to Example Co', 'Example card.', 9),
  ];
}

/** Demo cards show only when the board has nothing of its own. */
export const showDemo = (state, enabled = true) => enabled && !hasBoardData(state);

/** The cards to draw: the board's own, or the examples while it is empty. Never written back to state. */
export const visibleCards = (state, { enabled = true, now = Date.now() } = {}) =>
  showDemo(state, enabled) ? demoCards(now) : state?.cards ?? [];
