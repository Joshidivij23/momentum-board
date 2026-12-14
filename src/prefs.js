import { useEffect } from 'react';
import { usePersistentState } from './lib.js';

// Display preferences live in their own key so board data (momentum-board/v1) is never touched.
const PREFS_KEY = 'momentum-board/prefs';
const THEMES = ['system', 'light', 'dark'];

const osReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export function usePrefs() {
  const [prefs, setPrefs] = usePersistentState(PREFS_KEY, () => ({
    theme: 'system',
    reduceMotion: osReducedMotion(),
    menuHand: 'right', // which corner the phone page dial sits in
  }));

  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = prefs.theme;
    root.dataset.motion = prefs.reduceMotion ? 'reduce' : 'full';
  }, [prefs]);

  return {
    prefs,
    cycleTheme: () => setPrefs((p) => ({ ...p, theme: THEMES[(THEMES.indexOf(p.theme) + 1) % THEMES.length] })),
    toggleMotion: () => setPrefs((p) => ({ ...p, reduceMotion: !p.reduceMotion })),
    setPref: (key, value) => setPrefs((p) => ({ ...p, [key]: value })),
  };
}
