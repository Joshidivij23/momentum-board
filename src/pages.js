import { useEffect, useState } from 'react';

/**
 * Sidebar pages. `column` pages show one board column; `feed` pages list career-ops roles
 * that aren't on the board. `sub` is the line under the page's big title. The URL hash (#/queue) keeps the page across reloads.
 */
export const PAGES = [
  { id: 'home', title: 'Home', emoji: '🏠' },
  { id: 'postings', sub: 'New roles to queue or skip.', title: 'Postings', emoji: '🔎', feed: 'pending' },
  { id: 'queue', sub: 'Roles to apply to next.', title: 'Queue', emoji: '📋', column: 'ideas' },
  { id: 'applied', sub: 'Sent, waiting to hear back.', title: 'Applied', emoji: '📨', column: 'applied' },
  { id: 'interviewing', sub: 'Conversations in progress.', title: 'Interviewing', emoji: '🎙️', column: 'interviewing' },
  { id: 'follow-up', sub: 'People to check in with.', title: 'Follow-up', emoji: '🔁', column: 'follow-up' },
  { id: 'deadlines', sub: 'What is due, and when.', title: 'Deadlines', emoji: '⏳', column: 'deadlines' },
  { id: 'offers', sub: 'Offers and closed roles.', title: 'Offers/Closed', emoji: '🏁', column: 'offers' },
  { id: 'skipped', sub: 'Roles you passed on.', title: 'Skipped', emoji: '🚫', feed: 'skipped' },
  { id: 'board', sub: 'Every card in one place.', title: 'All (board)', emoji: '🗂️' },
];

const fromHash = () => {
  const id = window.location.hash.replace(/^#\/?/, '');
  return PAGES.some((p) => p.id === id) ? id : 'home';
};

export function usePage() {
  const [page, setPage] = useState(fromHash);

  useEffect(() => {
    const onHash = () => setPage(fromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (id) => {
    if (id === page) return;
    setPage(id); // render now; the hash keeps it across reloads
    window.location.hash = `/${id}`;
    window.scrollTo(0, 0);
  };

  return [page, go];
}
