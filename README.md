# Momentum Board: an explainable job-matching engine and job-search tracker

[![Deploy](https://github.com/Joshidivij23/momentum-board/actions/workflows/deploy.yml/badge.svg)](https://github.com/Joshidivij23/momentum-board/actions/workflows/deploy.yml)

Momentum Board pulls job postings from six job-board APIs and scores each one against a candidate's CV. It then puts the
best roles on a phone-first board that works offline. Every score shows its working: which skills matched, which were
missing, and which rule capped it, with a quote from the posting.

**6** job-board APIs · **76** skills in the matching vocabulary · **4** weighted dimensions · **8** hard caps ·
**77** automated tests · **0** AI calls in the score

**[Live demo](https://joshidivij23.github.io/momentum-board/)**: no sign-up needed. Open **Postings** and tap a score to
see why a role got it. The demo scores against a made-up sample candidate, and anything you add stays in your browser.

https://github.com/user-attachments/assets/f6fd71d0-821b-4c65-8718-c769dabc70d6

| Why a role scored 4.9 | The app on a phone |
|---|---|
| <img src="docs/screenshots/match-breakdown.png" alt="JD match breakdown: 4.9 of 5, Strong, with the four weighted parts and the matched, related and missing skills" width="320"> | <img src="docs/demo.gif" alt="Demo: spinning the page dial to Deadlines, then swiping a card to close it and undoing" width="320"> |

**Status: working, and used for a real job search.** It runs as an installable web app on GitHub Pages and
as a private build on a home PC that holds the live job feed.

## How matching works

```mermaid
flowchart LR
  subgraph CO["career-ops (open source)"]
    SCAN["Scanner + AI evaluation"]
  end
  subgraph SYNC["Daily sync"]
    MERGE["Merge 3 sources,<br/>dedupe by normalised URL"] --> JD["Fetch full job text<br/>6 APIs, cached"]
    JD --> FLAGS["Work-authorisation<br/>red flags"]
  end
  subgraph APP["Dashboard"]
    SCORE["JD match:<br/>4 dimensions, 8 caps"] --> PICK["Best available score"]
    PICK --> BOARD["Postings, Top 5 today,<br/>auto-filled Queue"]
  end
  SCAN --> MERGE
  FLAGS --> SCORE
```

**1. Collect.** A daily sync reads the job tracker, evaluation reports, pending pipeline and rejection log from
[career-ops](https://github.com/career-ops-hq/career-ops), strictly read-only. It merges them into one feed and removes duplicates
by normalising each URL (host case, `www.`, trailing slashes and tracking parameters).

**2. Read the full posting.** For each pending role it fetches the complete job description from the job board's public
API: Greenhouse, Lever, Ashby, Workday and SmartRecruiters through career-ops' fetcher, plus Eightfold career sites
through a client written for this project. Text is cached, fetched six at a time, and retried after three days if a
board was down.

**3. Date it honestly.** Each role gets a freshness band from "0-48 hours" to "over 60 days". Only APIs whose dates were
checked against live postings count as "posted"; everything else is labelled "first seen" or "age unknown".

**4. Flag what would block an application.** Export control, no visa sponsorship, 5+ years and graduation windows are
flagged with the exact sentence that triggered them. Equal-opportunity boilerplate is filtered out first, so "without
regard to citizenship" never counts as a sponsorship rule.

**5. Score it (rule-based, not AI).** The description is split into sections by its headings. A skill under
Requirements counts twice as much as one under Nice to have. Each of 76 skills is matched with its spelling variants,
then credited by how strong the candidate's evidence is:

| Evidence in the CV | Credit |
|---|---|
| Used in work or project bullets | 100% |
| Only in the Skills list | 60% |
| A related skill in the same family (Zephyr when they ask for FreeRTOS) | 35% |

Four dimensions make up the 1-5 score:

| Dimension | Weight | Looks at |
|---|---|---|
| Skills match | 45% | weighted skill coverage, less certain when few skills are named |
| Role fit | 20% | the title against primary, secondary and adjacent target roles |
| Level fit | 20% | seniority words, years asked (a master's path is read correctly), PhD and graduation rules |
| Location, pay, work authorisation | 15% | US or remote-US, pay against a floor and target, sponsorship |

Then eight hard caps apply, so a great skills match can't hide a dealbreaker:

| Dealbreaker | Score can't go above |
|---|---|
| Export control or citizenship required | 1.0 |
| Senior title, too many years required, or outside the US | 2.0 |
| Off-target role, or research / PhD track | 2.5 |
| Graduation window doesn't fit | 3.0 |
| Pay below the floor | 3.5 |

**6. Show the best score available, and say which one it is.** A role shows, in order: the career-ops AI evaluation, the
JD match above, career-ops' quick pre-screen rank, or a guess from the title alone. A title guess is always marked
"~3.7 est." with a dashed bar, so it never passes for a real score.

**7. Act on it.** Evaluated roles land in Queue sorted by score, without duplicates or resurrecting deleted cards. Home
picks the five things to do today: deadlines within three days first, then the best-fit roles. An apply panel opens the
tailored CV, the evaluation report, a cover-letter draft and saved answers to copy. Sensitive answers are marked
"paste manually", and nothing is ever filled in or submitted automatically.

## Design decisions

- **Never guess.** Dates that are unclear are flagged "needs review", not filled in. Estimated scores are labelled as
  estimates.
- **Explain every score.** A tap shows the four dimensions, the cap that applied with its quote, and matched, related
  and missing skills.
- **Red means a real blocker.** Only export control, sponsorship and years get a red chip. Status is never shown by
  colour alone.
- **Undo, not "are you sure?".** Deleting, finishing or skipping shows an Undo that also takes back any points.
- **Calm by default.** Old cards glow cool to violet instead of turning red, and every animation respects reduced motion.
- **Assist, don't automate.** The app prepares everything for an application but never sends one.

## More features

- **Deadlines planner:** paste messy notes or a table and review what was found before saving. More than 20 checks flag
  anything uncertain: no am/pm, weekday only, no year, day/month order. It catches duplicates, handles time zones and
  exports to calendar (`.ics`). On the home PC it can also read a photo of handwritten notes.
- **Points for real progress:** applying, interviewing and following up earn points, levels and a daily streak. Each
  step pays once per card, so moving cards back and forth earns nothing.
- **Phone experience:** spin a dial to change page, and swipe a card right for done or left to close it, both with Undo.
- **Offline and installable:** a hand-written service worker keeps the whole app working with no connection.
- **Your data stays yours:** export or import the whole board as a file, with a review step first.

| Home | Dial | Swipe | Deadlines |
|---|---|---|---|
| ![Home page with points and the week ahead](docs/screenshots/home.png) | ![Page dial with labels on an arc](docs/screenshots/dial.png) | ![Swiping a card to mark it done](docs/screenshots/swipe.png) | ![Deadlines page](docs/screenshots/deadlines.png) |

## Sync without losing work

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

Every change is saved on the device first, then synced. Each save carries the revision it was based on. If another
device saved first, the save is refused, merged card by card (the newest edit wins, and deletions stay deleted) and
tried again, so neither device overwrites the other. Before a device is linked, its upload is read back and checked.
On the home PC, a small server keeps one board for every device on the Wi-Fi, with five rolling backups. Details are in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Security and privacy

- **Row level security:** database policies limit each signed-in user to their own row. See [supabase/schema.sql](supabase/schema.sql).
- **Publishable key only:** the browser gets Supabase's public key, and the build fails if given any other kind.
- **Two builds from one codebase:** the public build leaves out the job feed, server routes and photo reading entirely.
- **Build leak check:** the public build fails if private files, server routes or secret keys end up in it.
- **Pre-push scan:** a Git hook checks every commit for keys, private files and a private word list before it leaves the PC.
- **Locked-down home server:** it answers only private-network addresses and checks Host and Origin headers.

## Tech stack

| Part | Built with |
|---|---|
| App | React 19, Vite 8, plain JavaScript and CSS |
| Matching engine | Plain JavaScript rules, no AI and no dependencies |
| Job data | career-ops and six job-board APIs, synced by a Node script |
| Offline | Hand-written service worker and web manifest |
| Sync and sign-in | Supabase (Postgres, email links) |
| Hosting | GitHub Pages, deployed by GitHub Actions |
| Local server (optional) | Node built-in modules, plus the Claude SDK for optional photo reading |
| Tests | Node's built-in test runner |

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
| `src/jdScore.js`, `src/postingRules.js` | The matching engine and the red-flag rules |
| `scripts/sync-career-ops.mjs` | The daily sync: merge, dedupe, fetch job text |
| `src/App.jsx`, `src/components/` | The board and its pages |
| `src/storage.js`, `src/syncMerge.js` | Saving, syncing and merging |
| `src/cloud.js`, `src/cloudRemote.js` | Supabase sign-in and sync |
| `src/deadlines.js` | Deadline parsing, time zones and `.ics` export |
| `src/wheel.js`, `src/swipe.js` | Dial and swipe geometry |
| `server/` | Optional local server |
| `scripts/`, `.githooks/` | Sync, leak check, icons and the pre-push scan |
| `tests/` | Automated tests, including the matching engine |

## Limitations and roadmap

- **The job feed needs the home PC.** It comes from a private career-ops setup, so the public app lists example roles
  and the postings you add. Next: let visitors paste their own CV to score against.
- **The skill vocabulary covers embedded and robotics roles.** Target roles, pay and years are already settings. Next:
  load the vocabulary from settings too.
- **Sign-in is owner-only for now.** It uses Supabase's built-in email, which only reaches the project team.
- **Sync tests use a stand-in database.** Next: an automated two-account test of the row level security policies.
- **No linter or browser tests yet.** The look and gestures are checked by hand on an iPhone.

## Background

Built for my own job search. I designed the matching rules, the data model, the sync and the security model, and tested
everything on real devices. I used Claude Code as a pair programmer, and it wrote most of the code.

The job scanning and AI evaluation come from [career-ops](https://github.com/career-ops-hq/career-ops), an open-source project.
The rule-based matching engine, the sync and freshness layer, and the dashboard are this project's own work.

## License

[MIT](LICENSE)
