# CLAUDE.md — Momentum Board

Personal job-search kanban (React 19 + Vite 8). Tracks roles from Queue to Offers with points, streaks
and aging cards; lists career-ops postings to triage; has a Deadlines planner (paste / import / photo,
.ics export). A small Node server keeps one shared board state for every device on the home Wi-Fi.
Full picture: `docs/ARCHITECTURE.md` (public) and `docs/STATE.md` (working notes, gitignored: this PC only).

## Run, build, preview
- `npm install` once.
- `npm run serve` — builds, then starts `server/index.mjs` on http://localhost:4173 (board + `/api/state`).
  `start-board.cmd` does the same without the build (needs an existing `dist/`).
- `npm run dev` — Vite on :5173 (fixed; Job Bot hands jobs to it). Proxies `/api` to :4173, so run the server too.
- `npm run build` — writes `dist/`. `npm run preview` serves `dist/` with no API (board shows "offline");
  it also uses port 4173, so stop the server first.
- `npm run build:public` — GitHub Pages app (base `/momentum-board/`, local-only, PWA) into `dist-public/`, then
  checks it for private data. `npm run preview:public` serves it on http://localhost:4174/momentum-board/.
- `npm run sync` — one-way read of `../career-ops` into `public/` (and `dist/`). A Windows scheduled task runs
  `scripts/run-sync.cmd` daily at 10:30 and logs to `sync.log`.
- `npm test` — Node's built-in runner on `tests/*.test.mjs` (fake "Example Co" data). No linter.
- Don't start servers or browsers inside a session (low memory): give the user the PowerShell commands.

## Local server
- An always-on server starts at Windows login: Task Scheduler task "Momentum board server" runs
  `scripts/run-server.cmd` (hidden, restarts on crash) on port 4173 and serves the latest build.
- NEVER tell the user to run `npm run serve` or `npm run preview` on 4173. To test: `npm run build`, then refresh
  http://localhost:4173 (phone: the PC's LAN IP on 4173, see `docs/STATE.md`). The public build preview stays on 4174.

## Folder map
- `src/App.jsx` — all board state changes (cards, points, postings, deadlines, pages, shortcuts).
- `src/components/` — UI pieces (one component per file). `src/styles.css` — all styles.
- `src/storage.js` + `src/syncMerge.js` — localStorage cache + server sync, per-record merge with tombstones.
- `src/cloud.js` + `src/cloudRemote.js` — Supabase sign-in and sync (off without `VITE_SUPABASE_*`); table in `supabase/schema.sql`.
- `src/careerOps.js`, `src/jdScore.js`, `src/postingRules.js` — feed loading, fit/JD scoring, posting flags.
- `src/deadlines.js` — deadline parsing, time zones, repeats, duplicates, .ics. `src/lib.js` — columns, points, dates.
- `server/index.mjs` — static + `/api/state`; `server/photoRead.mjs` — `/api/read-photo` (this PC only).
- `src/boardBackup.js` — whole-board export/import. `tests/` — Node tests.
- `src/config.js` — personal settings from `momentum.config.json` (gitignored; template `momentum.config.example.json`,
  fake values). Injected into the browser by `vite.config.js` (no paths); restart dev after editing.
- `pwa/` — public-build assets only (manifest, icons from `npm run icons`); `src/pwa.js` + SW written by `vite.config.js`.
  `src/demo.js` — Example Co cards shown (never saved) while a public board is empty.
- `.github/workflows/deploy.yml` — on push to main: test, public build + leak check, deploy to GitHub Pages.
- `.githooks/pre-push` — secret/personal-data scan of pushed commits (enable: `git config core.hooksPath .githooks`).
- `scripts/` — career-ops sync. `public/` — feed, CV PDFs, reports written by the sync (personal).
- `data/` — server state + 5 rolling backups (gitignored). `.backup/<date>-<topic>/` — copies taken before big changes.

## Conventions
- Match the existing style: plain JS + JSX, function components, hooks, short doc comment on top of each module.
- Shared logic files (`syncMerge.js`, `postingRules.js`, `deadlines.js`, `jdScore.js`) stay import-free so Node can load them.
- Every board change goes through `setData` (stamps `updatedAt`, records deletions). Never write `momentum-board/v1` directly.
- Undo in a toast over confirm dialogs. Never invent dates: unsure items are flagged "needs review".
- Calm, low-clutter UI with a review step before anything is saved; respect reduced motion.
- Before a large change, copy the touched files to `.backup/<YYYY-MM-DD>-<topic>/`.

## Rules
- Free tools only. Don't add paid services, APIs or dependencies (note: photo reading already uses the
  paid Claude API with the user's own key; don't extend it without asking).
- Never push, publish or delete anything without the user's OK.
- Do not touch `../career-ops` or `../job-bot` (read-only for the sync; never write there).
- Keep this board and the Job Bot dashboard separate; the only link is `?add=<card JSON>`.
- Never put personal data, real job lists or secrets in anything that could be committed publicly
  (`public/cv`, `public/reports`, the feed, `data/`, `.backup/`, `.env`, `sync.log` are personal).
- Demo or sample data must be fake ("Example Co"). Personal values go in `momentum.config.json`, never in code.
- At the end of every session, update `docs/STATE.md` (local only; features, decisions, bugs, next steps).
