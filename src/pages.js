import { useEffect, useState } from 'react';

/**
 * Sidebar pages. `column` pages show one board column; `feed` pages list career-ops roles
 * that aren't on the board. The URL hash (#/queue) keeps the page across reloads.
 */
export const PAGES = [
  { id: 'home', title: 'Home', emoji: '🏠' },
  { id: 'postings', title: 'Postings', emoji: '🔎', feed: 'pending' },
  { id: 'queue', title: 'Queue', emoji: '📋', column: 'ideas' },
  { id: 'applied', title: 'Applied', emoji: '📨', column: 'applied' },
  { id: 'interviewing', title: 'Interviewing', emoji: '🎙️', column: 'interviewing' },
  { id: 'follow-up', title: 'Follow-up', emoji: '🔁', column: 'follow-up' },
  { id: 'deadlines', title: 'Deadlines', emoji: '⏳', column: 'deadlines' },
  { id: 'offers', title: 'Offers/Closed', emoji: '🏁', column: 'offers' },
  { id: 'skipped', title: 'Skipped', emoji: '🚫', feed: 'skipped' },
  { id: 'board', title: 'All (board)', emoji: '🗂️' },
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
