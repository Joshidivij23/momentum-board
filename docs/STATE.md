# Momentum Board — state of the project

Last updated: 2026-12-11 (session 13: blank-page fix for the Pages app and server auto-start at login; tests + public build pass).

## Architecture

**Stack:** React 19, Vite 8 (`@vitejs/plugin-react`), Geist font, Phosphor icons. Server: Node built-ins only
(`node:http`), plus `@anthropic-ai/sdk` for photo reading. Plain JS/JSX, no TypeScript, no router library,
no state library. Local git repo on `main` (remote `origin`); pre-push hook enabled via core.hooksPath.

**Where state lives**
- Board state (one JSON object): `cards`, `completed`, `progress`, `myPostings`, `deadlines`, maps `coSeen`
  and `coDismissed`, plus sync metadata `_deleted` (tombstones), `_keyTimes`, `_savedAt`.
- Server copy: `data/board-state.json` (written temp-then-rename; previous 5 copies in `data/backups/`).
- Browser copy: localStorage `momentum-board/v1` (cache and offline fallback).
- Other localStorage keys: `momentum-board/prefs` (theme, motion), `momentum-board/sync` (device linked),
  `momentum-board/profile` (last scoring profile), `momentum-board/photo-glossary`, one-time backups
  (`…/v1-pre-sync-backup`, `…/v1-backup-2026-10-30`, `…/v1-device-backup-<time>`) and pre-import copies
  (`…/v1-pre-import-<ISO>`, newest 3 kept).
- Personal settings: `momentum.config.json` (gitignored): graduation, pay floor/target, max years, home time zone,
  career-ops / job-bot paths, target-role keywords and labels. Read by `src/config.js`; missing or bad values fall
  back to fake defaults (same as `momentum.config.example.json`).
- Career-ops data: `public/career-ops-feed.json`, `public/cv/*.pdf`, `public/reports/*.txt`, written by the sync.
  Job-description cache: `data/jd-cache.json`.

**Main pieces**
- `src/App.jsx` — owns the board: card add/edit/move/delete (with Undo), points and levels, streaks, career-ops
  merge, postings actions (add to Queue/Applied, skip, restore, add your own), deadline planner actions,
  keyboard shortcuts, drag and drop, "surprise me", Job Bot hand-off (`?add=`).
- `src/storage.js` — `useBoardState`: loads, debounced saves (700 ms), retries every 30 s offline, verifies the
  first upload before linking a device, asks before merging two different boards.
- `src/syncMerge.js` — shared by browser and server: last write wins per record (`updatedAt`), tombstones
  so deletions don't come back, de-duplicates the same role added on two devices.
- `src/pages.js` — hash pages: Home, Postings, Queue, Applied, Interviewing, Follow-up, Deadlines,
  Offers/Closed, Skipped, All (board).
- `src/careerOps.js` — loads the feed (on open, on refocus, every 5 min), folds evaluated/applied roles into
  cards, your own postings, fit score (career-ops score > JD match > pre-screen > title estimate).
- `src/jdScore.js` — rule-based JD match (1–5) against the CV profile in the feed. `src/postingRules.js` —
  freshness bands and warning flags (export control, no sponsorship, 5+ yrs, graduation window).
- `src/deadlines.js` — line/JSON/paste parsing, time zones (home zone from the config), weekly repeats,
  duplicate checks, .ics export, photo prompt.
- Components: `Header` (stats, level, streak, sync indicator, theme menu), `Sidebar`, `HomePage` (+`WeekStrip`),
  `Column`/`Card` (aging glow, one next-action button), `CardModal` (edit), `CareerOpsTrays` (Postings and
  Skipped lists), `AddPosting`, `ApplyPanel` (assisted apply: links and copy buttons only, never submits),
  `MatchBreakdown`, `MomentumLog` (today's log), `DeadlinePlanner`, `PhotoImport`, `SyncUi`, `Burst`
  (celebration), `ErrorBoundary`, `Icon`.
- `server/index.mjs` — serves `dist/`, GET/PUT `/api/state`; answers loopback/private-network clients only,
  Host and Origin checks, 5 MB body limit, one write at a time. `server/photoRead.mjs` — `/api/read-photo`.
- `scripts/sync-career-ops.mjs` — reads career-ops (tracker, reports, pipeline, discards, answers, CV) and the
  Job Bot feed, fetches public job descriptions, writes the feed. Never writes to career-ops.

## Features

**Exists today**
- Kanban with 6 columns, drag and drop, Undo on delete, points/levels/streaks, aging cards, keyboard shortcuts.
- Postings page from career-ops with freshness, flags, fit score; add your own posting; skip/restore.
- Assisted apply panel (tailored CV, report, answer bank, copy buttons).
- Deadlines planner: paste box, import box, review table, Today / Next 7 days, weekly repeats, duplicate
  checks, ET→CT, .ics export, JSON backup/restore; "This week" strip on Home.
- Photo import: guided copy-to-Claude-chat flow, and direct reading on this PC when `.env` has a key.
- Phone nav (under 640px; sidebar unchanged above): one floating glass bubble with the current page, opening a
  spinnable wheel of all pages (drag, flick with momentum, settles on an item; tap to go; tap outside, swipe down
  or Escape to close). `src/components/PhoneNav.jsx`, geometry/motion in `src/wheel.js` (tested 360–430px).
  Look: always-dark frosted overlay; a dial centred low on the screen (SVG ring of 10 icon segments, metal knob in CSS gradients), selected
  segment raised at the top, a connector line to the page names on an arc above it (`fanStyle`), counts as small badges.
- Phone card swipe (under 640px): right = Done (same `completeCard`, points, burst; toast with Undo via
  `undoCompletion`), left = Close (same as the PC's `s` key: move to Offers/Closed, +10 pts; Undo moves it back and
  takes the points back). Locks to sideways after 6px (then scrolling is blocked, so Safari can't cancel it); commits past 28% of the
  width or on a flick (flicking back cancels), else springs back; label pops at the threshold; reduced motion = no spring/slide. "Mark done" button in the Edit
  card sheet (phones only). Rules in `src/swipe.js` (tested). Desktop unchanged (no Undo toast on PC Done).
  Session 10: one shared wrapper `src/components/Swipeable.jsx` for board cards and Home "Top 5" rows; dragging
  writes translate3d straight to the DOM once per frame (no React re-render); spring back 260ms, slide off 200ms;
  emerald / slate gradients, label fades and grows with the drag, icon pops at 40%. Phone toast = dark frosted
  pill above the nav bubble, hides after 5 s with a slide-out (desktop toast timing unchanged).
- App icon (session 11): white-to-silver trishul with a damru knot on black, drawn by `scripts/make-icons.mjs`
  (Node only; one shape → `pwa/icons/icon.svg` + apple-touch 180, 192, 512, maskable 512, favicon 32). Used in both
  builds (`appIcons` in vite.config.js copies it into `dist/icons` for this PC's build), as the header logo and the
  favicon; `apple-mobile-web-app-title` "Momentum". Old bolt icons in `.backup/2026-12-09-trishul-icon/`.
  iOS caches Home Screen icons: remove and re-add the shortcut. No favicon in `npm run dev`.
- Server auto-start: Windows task "Momentum board server" runs `scripts/run-server.cmd` hidden at login (conhost --headless),
  restarts it 10 s after a crash, logs to `server.log`. It doesn't build: run `npm run build` after code changes, and restart
  the task after `server/` changes. Don't also run `npm run serve` (same port). The iPhone Home Screen app uses this LAN server,
  so a blank page there usually means the server was not running.
- Multi-device sync over the home Wi-Fi; light/dark/system theme; reduced motion.
- Public build (`npm run build:public`, for your GitHub Pages site at /momentum-board/): local-only board (no
  server code in the bundle), no career-ops feed, no photo reading (copy-to-chat steps only), no Job Bot hand-off,
  fake default settings; PWA manifest + iOS tags + hand-written offline service worker; Example Co demo cards
  drawn only while the board is empty (never saved, so export/merge never see them). A check script fails the
  build if CVs, reports, the feed, server routes, the SDK, your config values or blocklisted words appear.
- Whole-board export/import (header settings menu → "Your data"): JSON file with header `app`, `schema_version` 1,
  `exported_at`; review screen with counts and what would be removed; Merge (keeps original `updatedAt`) or
  Replace (type REPLACE); pre-import copy in localStorage and Undo. Works with no server.

**Planned / wanted**
- Public release (see gaps below). [unsure] No other planned features are written down in the repo.

## Decisions and why
- Separate from the Job Bot dashboard (:5174); only link is "Send to Momentum" — the user asked to un-mix them.
- Career-ops is one-way and read-only — the board must never change the user's real tracker.
- Server + per-record merge with tombstones — same board on phone and PC without overwriting edits.
- Undo instead of confirm dialogs; review step before saving deadlines; dates never invented — for a
  calm, low-clutter workflow.
- Demo cards removed (2026-10-30) at the user's request; new installs start empty (backup kept first).
- Photo reading: this PC only, same-origin, key in `.env`, photo never stored — so others on the Wi-Fi
  can't spend the API credit.
- Fixed port 5173 for dev — Job Bot hands jobs to that address.
- Personal values live in a gitignored config, not in code, so the repo can go public. Career-ops'
  profile still wins for pay floor/target and max years when it has them; the config fills in when it doesn't.
  The browser bundle gets only browser-needed settings (never the paths).
- Deploy: GitHub Actions (`.github/workflows/deploy.yml`, official Pages actions, minimal permissions). The leak
  check skips config/blocklist only when CI=true (they are private, never in the repo) and fails locally if missing.
- Public build: separate assets folder (`pwa/`) so `public/` (CVs, reports, feed) is never copied; `__PUBLIC__`
  switches hooks at module level so the server code is tree-shaken out; SW cache names start with
  `momentum-board-` (all Pages sites of one user share an origin); updates wait for a tap on "Reload".
- Import Merge uses `setData(…, { stamp: false })` so imported records keep their own times; Replace is stamped
  as a new change on purpose, so it also replaces the server and linked devices (warned on screen).

## Known bugs and gaps
- Photo reading uses the paid Claude API; this conflicts with the new "free tools only" rule. Not tested with a real key.
- A build made with your `momentum.config.json` present has your graduation, pay, zone and keywords in the JS;
  build a public deploy (GitHub Pages) without it. The JD scorer's skill list and a few notes are still
  embedded/robotics-flavoured (`src/jdScore.js`).
- Pre-push hook: enabled; tested on a throwaway branch (fake key blocked, clean range passed), not yet on a real
  `git push`. Blocklist holds the feed companies only so far.
- Phone wheel not yet tried on a real phone (only Node tests + render check). Bubbles show short names
  (Interview, Offers, All); the full name of the top item is shown in the middle. Restyle (session 8) only checked
  by build and tests, not visually; backup of the previous look in `.backup/2026-12-09-phone-nav-look/`.
  Page pill: icons clipped on a real iPhone (fixed box with left: 50% shrank to half the screen); fixed with
  width: max-content + 18px side padding, label truncates first. Not yet re-checked on the phone.
- Design pass (2026-12-11, not committed, not yet seen on a phone): new dark theme on every device (near-black, charcoal
  borderless cards, lime/lavender/silver gradient on Home's hero and progress bars, pastel type chips, pill buttons; tokens at
  the top of `src/styles.css`), light theme keeps its colors. Home opens with `Hero.jsx` (greeting + `Stats` from
  `Header.jsx`; name from `displayName` in momentum.config.json), then This week and Top 5 as separate cards. Phones: round +
  beside the page pill, Move inside the card's ⋯ menu, swipe left says "Move to Closed", one-time swipe hint
  (`prefs.swipeHintSeen`). Left out: bottom tab bar.
- Full design pass (2026-12-11, tested on the iPhone): every page opens with a hero
  (`PageHero` in Hero.jsx; Home keeps the bright gradient), section labels instead of nested grey boxes, light next-step pills,
  gradient score bars (`ScoreBar`; dashed when estimated), postings and deadlines as cards, All stacks its columns on phones.
  The page pill, +, wheel and toasts share dark glass with a gradient edge. A spin that lands on another page opens it
  after 300 ms (`OPEN_DELAY_MS` in PhoneNav.jsx). Swipe animations slowed to 245/355 ms.
- Dial redesign of the wheel (2026-12-11): tests and builds pass, phone check not yet recorded.
- Phase 4, cloud sync (2026-12-11): Supabase sign-in and sync, `src/cloud.js` (auth, calls), `src/cloudRemote.js`
  (save by revision + merge, tested with a fake database), `src/components/SignIn.jsx`, table in `supabase/schema.sql`. Off until
  VITE_SUPABASE_URL / VITE_SUPABASE_KEY are set (.env here, Actions variables on GitHub). Signed out, everything works as before
  (LAN sync on this PC, local-only on Pages); signed in, only Supabase is used. Not yet run against a real project. Built-in email:
  magic link only, project team only, 2 an hour; the Home Screen app needs the link pasted in. Custom SMTP (friends, codes) later.
- Wheel text showing through (2026-12-11): the minifier dropped `backdrop-filter` when a `-webkit-` copy came after it.
  Fixed, not committed: plain property only, overlay 95% dark. Not yet checked on the iPhone.
- Card swipe (sessions 9-10) not yet tried on a real iPhone. A swipe that starts at the screen's
  left edge triggers Safari's back gesture (can't be stopped by the page). "Mark done" in the Edit sheet completes the
  saved card: unsaved edits in the sheet are dropped. Swipe is touch/pen only (a mouse in a narrow window can't swipe).
  No swipe on Postings rows yet (they aren't cards; Skip exists there as a button).
- Blank white page on the iPhone after the ff090b7 deploy: the phone uses the LAN app and the server was not running
  (now auto-started). While looking, a separate Pages bug was reproduced in Chrome: a stale index.html pointing to deleted JS.
  Fixed: the service worker serves its own saved HTML, installs past the browser
  cache and rejects mixed versions; index.html shows a Reload message if the JS fails (`tests/serviceWorker.test.mjs`).
- Public build is deployed. Offline/install only work over https (Pages) or localhost.
  iOS: home-screen app storage may be separate from Safari tabs [unsure]; move boards with export/import.
- Server has no login; safe only on a trusted home network.
- Tests cover `boardBackup.js`, `config.js` and `demo.js`; no linter, no CI. `urlKey()` is duplicated in `careerOps.js`
  and the sync script (must match).
- Export/import not yet tried in a real browser or on a phone. Undo lives only in the 7 s toast; after that, the
  pre-import copy in localStorage must be restored by hand. Files over 5 MB are refused.
- Two deadline systems: the planner (`data.deadlines`) and cards in the Deadlines column.
- `usePersistentState` (`lib.js`, used for prefs) writes localStorage without try/catch. [unsure] if it can crash.
- `npm run preview` and the server both want port 4173.

## Data storage and export
- Saved automatically: server file + 5 rolling backups; browser localStorage copy; one-time backups in localStorage.
- Whole board: header settings menu → "Your data" → Export board (.json) / Import… (see Features).
- Deadlines only: Deadlines page → Backup: "Download (.json)" (`momentum-deadlines-backup` v1) and "Export … (.ics)".
  Restore: Deadlines page → "Restore from a file".

## Next steps
1. Create the GitHub repo, set Pages source to GitHub Actions, add the remote and push (the user runs these). (Remote added and `main` pushed; Pages source not checked.)
   Then check the Actions run and the live site on the phone.
2. Add your personal words (name, email, phone, username, university, city) to `.git/info/blocklist`; then decide on a remote.
3. Decide what to do about photo reading vs. "free tools only" (keep, make optional, or remove).
4. Try export → import (Merge and Replace, then Undo) on the PC and on the phone; add a "restore a pre-import copy" link.
5. Add a few Node tests for `syncMerge.js`, `deadlines.js`, `postingRules.js`.
6. Public-release prep: auth or local-only mode; build without the personal config; generic skill list.
