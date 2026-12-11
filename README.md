# Momentum Board: Offline-First Job-Search Kanban

[![Deploy](https://github.com/Joshidivij23/momentum-board/actions/workflows/deploy.yml/badge.svg)](https://github.com/Joshidivij23/momentum-board/actions/workflows/deploy.yml)

A phone-first job-search board that works offline and can sync across devices.

**[Live demo](https://joshidivij23.github.io/momentum-board/)**: no sign-up needed. It opens with made-up example cards, and anything you add stays in your browser.

![Demo: spinning the page dial to Deadlines, then swiping a card to close it and undoing](docs/demo.gif)

<!-- Screenshots: add these files to docs/screenshots/, then delete this line and the closing marker below.
| Home | Dial | Swipe | Deadlines |
|---|---|---|---|
| ![Home page with the week and top five cards](docs/screenshots/home.png) | ![Page dial with labels on an arc](docs/screenshots/dial.png) | ![Swiping a card to mark it done](docs/screenshots/swipe.gif) | ![Deadlines page](docs/screenshots/deadlines.png) |
-->

## What this is

A job search is a lot of small steps that are easy to lose track of. This board moves each role from Queue to Applied, Interviewing, Follow-up and Offers, shows the five things to act on today, and gives points and streaks for doing them.

**Status: working, and used for a real job search.** It runs as an installable web app on GitHub Pages. Cloud sync is new, and sign-in is limited to the project owner for now (see [Known limitations](#known-limitations)).

## Features

- **Dial navigation:** on phones, spin a dial to a page and it opens by itself.
- **Card swipe:** right marks a card done, left closes it, both with Undo.
- **Deadlines:** paste messy notes and review what was found before saving. Unclear dates are flagged, never guessed. Exports to calendar (`.ics`).
- **Job match score:** rates a pasted job description from 1 to 5 using written rules, not AI.
- **Offline and installable:** a service worker keeps the whole app available with no connection.
- **Your data stays yours:** export or import the whole board as a file, with a review step first.
- **Accessible motion:** respects reduced-motion settings, in light and dark themes.

## How it works

```mermaid
flowchart LR
  subgraph Device["Phone or PC"]
    UI["React app (PWA)"] <--> LS[("localStorage")]
    SW["Service worker"] --> UI
  end
  GH["GitHub Actions: test, build, leak check"] --> Pages["GitHub Pages"]
  Pages --> SW
  LS <-->|"when signed in and online"| SB[("Supabase: one board row per user, row level security")]
```

Every change is saved on the device first, then synced. If two devices change the board at once, the second save is refused, merged card by card (the newest edit wins, and deletions stay deleted), and tried again, so neither device overwrites the other. Details are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Tech stack

| Part | Built with |
|---|---|
| App | React 19, Vite 8, plain JavaScript and CSS |
| Offline | Hand-written service worker and web manifest |
| Sync and sign-in | Supabase (Postgres, email links) |
| Hosting | GitHub Pages, deployed by GitHub Actions |
| Local server (optional) | Node built-in modules |
| Tests | Node's built-in test runner |

## Security and privacy

- **Row level security:** database policies limit each signed-in user to their own row. See [supabase/schema.sql](supabase/schema.sql).
- **Publishable key only:** the browser gets Supabase's public key, and the build fails if given any other kind.
- **Build leak check:** the public build fails if private files, server routes or secret keys end up in it.
- **Pre-push scan:** a Git hook checks every commit for keys, private files and a private word list before it leaves the PC.
- **Personal settings stay local:** they live in gitignored files, with fake values in the committed examples.

## Run it locally

Needs Node 24, the version the deploy uses.

```bash
git clone https://github.com/Joshidivij23/momentum-board.git
cd momentum-board
npm install
npm run serve
```

Then open http://localhost:4173. The local server has no login and answers other devices on your home network, so use it only on a network you trust, or set `HOST=127.0.0.1` first.

Everything above works without any keys. To turn on sign-in, copy `.env.example` to `.env`, add your own Supabase URL and publishable key, and run [supabase/schema.sql](supabase/schema.sql) once in your project.

```bash
npm test
```

## File map

| Path | What it holds |
|---|---|
| `src/App.jsx`, `src/components/` | The board and its pages |
| `src/storage.js`, `src/syncMerge.js` | Saving, syncing and merging |
| `src/cloud.js`, `src/cloudRemote.js` | Supabase sign-in and sync |
| `src/wheel.js`, `src/swipe.js` | Dial and swipe geometry |
| `src/deadlines.js`, `src/jdScore.js` | Deadline parsing and job match rules |
| `server/` | Optional local server |
| `scripts/`, `.githooks/` | Leak check, icons and the pre-push scan |
| `tests/` | Automated tests |

## Known limitations

- **Sign-in is owner-only.** It uses Supabase's built-in email, which only reaches the project team.
- **Sync tests use a stand-in database.** The row level security policies don't have an automated two-account test yet.
- **Automatic job postings need my PC.** They come from a separate private tool, so the public app only lists postings you add.
- **The job match score is tuned for embedded and robotics roles.**
- **No linter or browser tests yet.** The look and gestures are checked by hand on an iPhone.

## Background

A personal project, built for my own job search. Built with Claude Code as a pair programmer, which wrote most of the code. I owned product, design and security decisions, and tested it on real devices.

## License

[MIT](LICENSE)
