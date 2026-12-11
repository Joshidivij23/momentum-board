#!/usr/bin/env node
/**
 * Runs after `npm run build:public`: fails if dist-public/ holds anything that must stay on this PC.
 * - files: CVs, reports, the career-ops feed;
 * - text: server routes (/api/), the Claude SDK, the feed name, photo reading, your momentum.config.json values,
 *   and the words in .git/info/blocklist (whole words, case-insensitive).
 * Prints file names and rule names only, never the matched private word. Node built-ins only.
 *
 * Your config and blocklist are private, so they are not in the repo. In CI (CI=true, set by GitHub Actions) their
 * checks are skipped with a log line; on this PC a missing file fails the check, so it is never skipped by accident.
 * The file, route, SDK and feed checks always run.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { CONFIG_FILE, loadConfigFile, ROOT } from './loadConfig.mjs';
import { DEFAULTS } from '../src/config.js';

const IN_CI = process.env.CI === 'true';
/** True when the private file is there; in CI a missing one is skipped (logged), elsewhere it fails the check. */
function havePrivate(file, what) {
  if (existsSync(file)) return true;
  if (IN_CI) {
    console.log(`SKIPPED (CI=true): no ${what}, so its checks did not run. Files, /api/, the SDK and the feed are still checked.`);
    return false;
  }
  console.error(`Public build check FAILED: ${relative(ROOT, file)} is missing. It is needed on this PC (only CI may skip it).`);
  process.exit(1);
}

const OUT = resolve(ROOT, process.env.CHECK_DIR ?? 'dist-public'); // CHECK_DIR: only to test this check itself
if (!existsSync(OUT)) {
  console.error('dist-public/ is missing: run npm run build:public');
  process.exit(1);
}

const files = readdirSync(OUT, { recursive: true, withFileTypes: true })
  .filter((d) => d.isFile())
  .map((d) => relative(OUT, join(d.parentPath ?? d.path, d.name)).replaceAll('\\', '/'));
const problems = [];

for (const f of files) {
  if (/^(cv|reports)\//.test(f) || f.includes('career-ops-feed')) problems.push(`${f}: private file`);
}

const isServiceKey = (jwt) => Buffer.from(jwt.split('.')[1], 'base64url').toString().includes('service_role');

const rules = [
  // /api/broadcast is a route of Supabase's own, inside its library.
  ['server route', (t) => t.replaceAll('/api/broadcast', '').includes('/api/')],
  ['Claude SDK', (t) => /anthropic/i.test(t)],
  ['career-ops feed', (t) => t.includes('career-ops-feed')],
  // The key in the bundle must be the publishable one. (An old-style secret key is a token with this role inside.)
  ['Supabase secret key', (t) => /sb_secret_\w{8,}/.test(t) || (t.match(/eyJ[\w-]+\.eyJ[\w-]+/g) ?? []).some(isServiceKey)],
  ['photo reading route', (t) => t.includes('read-photo')],
];

// Your own settings, where they differ from the fake defaults (checked raw and as they look inside a JS string).
const mine = havePrivate(CONFIG_FILE, 'momentum.config.json') ? loadConfigFile() : {};
const personal = [
  ['your displayName', mine.displayName],
  ['your graduation date', mine.graduation !== DEFAULTS.graduation && mine.graduation],
  ...Object.entries(mine.keywords ?? {}).map(([k, v]) => [`your keywords.${k}`, v !== DEFAULTS.keywords[k] && v]),
  ...Object.entries(mine.roleLabels ?? {}).map(([k, v]) => [`your roleLabels.${k}`, v !== DEFAULTS.roleLabels[k] && v]),
].filter(([, v]) => typeof v === 'string' && v.length > 3);
// A value that is also written in the source code (e.g. "embedded" in the JD scorer) can't tell us the config
// leaked, so only values found nowhere in src/ (outside config.js) are checked.
const SRC = join(ROOT, 'src');
const source = readdirSync(SRC, { recursive: true, withFileTypes: true })
  .filter((d) => d.isFile() && /\.(js|jsx)$/.test(d.name) && d.name !== 'config.js')
  .map((d) => readFileSync(join(d.parentPath ?? d.path, d.name), 'utf8'))
  .join('\n');
let skipped = 0;
for (let i = personal.length - 1; i >= 0; i--) {
  if (source.includes(personal[i][1])) {
    personal.splice(i, 1);
    skipped++;
  }
}
for (const [name, v] of personal) {
  const escaped = JSON.stringify(v).slice(1, -1);
  rules.push([name, (t) => t.includes(v) || t.includes(escaped)]);
}

const blockfile = join(ROOT, '.git', 'info', 'blocklist');
const words = havePrivate(blockfile, '.git/info/blocklist')
  ? readFileSync(blockfile, 'utf8')
      .split(/\r?\n/)
      .map((w) => w.trim().toLowerCase())
      .filter((w) => w && !w.startsWith('#'))
  : [];
const hasWord = (text, w) => {
  for (let at = text.indexOf(w); at !== -1; at = text.indexOf(w, at + 1)) {
    const before = text[at - 1] ?? '';
    const after = text[at + w.length] ?? '';
    if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return true;
  }
  return false;
};

for (const f of files.filter((x) => /\.(js|html|css|json|webmanifest|txt|svg)$/.test(x))) {
  const text = readFileSync(join(OUT, f), 'utf8');
  for (const [name, test] of rules) if (test(text)) problems.push(`${f}: ${name}`);
  const low = text.toLowerCase();
  words.forEach((w, i) => hasWord(low, w) && problems.push(`${f}: blocklisted word #${i + 1}`));
}

if (problems.length) {
  console.error(`Public build check FAILED (${problems.length}):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(
  `Public build check passed: ${files.length} files, ${rules.length} rules, ${words.length} blocklisted words` +
    (skipped ? ` (${skipped} config value(s) skipped: also in the source code)` : '') + '.'
);
