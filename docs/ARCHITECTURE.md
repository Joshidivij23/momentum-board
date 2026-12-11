# Architecture

How Momentum Board stores, syncs and protects data. For features and setup, see the [README](../README.md).

## Two builds from one codebase

| | Public app | Local app |
|---|---|---|
| Command | `npm run build:public` | `npm run build` |
| Runs on | GitHub Pages | A home PC, over the local network |
| Board saved in | The browser, plus Supabase when signed in | The local server, or Supabase when signed in |
| Job postings feed, photo reading | No | Yes |

A build-time flag (`__PUBLIC__`) leaves the local-only code out of the public bundle. `npm run build:public` also expects the owner's private config and word list, and fails without them so the check can't be skipped by accident. Only GitHub Actions may skip that part.

## Board data

The board is one JSON object holding cards, points history, saved postings and deadlines. Each record has an id and an `updatedAt` time. Deleting a record leaves a marker, so it can't come back from a device that hasn't heard about it yet.

## Sync

1. A change is saved to localStorage right away.
2. A moment later it's sent to Supabase, along with the revision number this device last saw.
3. If that revision is still current, the save goes through and the revision goes up by one.
4. If not, another device saved first. This device fetches that version, merges and tries again.
5. Offline, changes wait on the device. Sync runs again on reconnecting, or on returning to the app.

Merging (`src/syncMerge.js`) works per record, and the newest edit or deletion wins. Two limits follow from that: if the same card is edited on two devices, only the newer edit survives, and "newer" depends on each device's clock.

Before a device's board is linked, it's uploaded, read back and compared. If that device and the cloud hold different boards, the app asks before combining them. Each account has its own copy in the browser, so two people sharing one don't mix boards.

## Security

| Risk | Protection |
|---|---|
| One user reading another's board | Row level security: every policy requires `auth.uid() = user_id` |
| A visitor who isn't signed in | No table access at all |
| A secret key reaching the browser | The build accepts only a publishable key, and the leak check looks for secret ones |
| Personal files reaching the public site | Separate assets folder, plus the leak check |
| Secrets reaching GitHub | Pre-push scan of every commit, and gitignored settings |
| A link that signs you in to someone else's account | A sign-in link only works in a browser that just asked for one, for the same email |
| One user filling the database | 5 MB limit per board |

The project owner can read stored boards from the Supabase dashboard. The sign-in screen says so.

The local server has no login. It only answers private-network addresses and checks where requests come from, so it's meant for a trusted home network.

## Offline

The service worker saves every file of a version together and serves the page from that saved copy, so the HTML always matches its JavaScript. A new version waits until you tap Reload.
