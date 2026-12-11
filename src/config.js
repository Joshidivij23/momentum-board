/**
 * Personal settings (graduation, pay, years, home time zone, target-role keywords, career-ops / job-bot paths).
 *
 * Your own values live in momentum.config.json at the project root (gitignored); momentum.config.example.json
 * shows the shape with fake values. Missing file, missing keys or bad values fall back to DEFAULTS, so the app
 * always runs.
 *
 * How values arrive:
 * - browser: vite.config.js reads the file and injects the browser-safe part as __MOMENTUM_CONFIG__ (never the paths);
 * - Node (sync script): resolveConfig(loadConfigFile()) from scripts/loadConfig.mjs;
 * - Node tests may set globalThis.__MOMENTUM_CONFIG__ before importing.
 *
 * Plain ESM with no imports so Node can load it directly.
 */

// Fake example values; keep in step with momentum.config.example.json (a test checks this).
export const DEFAULTS = {
  displayName: '', // shown in Home's greeting; empty = no name
  graduation: '2027-05', // YYYY-MM
  payFloor: 50000,
  payTarget: 70000,
  maxYears: 3,
  homeZone: 'America/New_York',
  careerOpsDir: '../career-ops',
  jobBotFeed: '../job-bot/dashboard/public/job-feed.json',
  // Regex sources, matched case-insensitively against job titles (title*) and descriptions (role*).
  keywords: {
    titleStrong: 'backend|\\bapi\\b',
    titleRelated: 'software|platform|cloud|infrastructure|devtools',
    rolePrimary: 'backend|\\bapi\\b|web services?|microservices?',
    roleSecondary: 'platform|infrastructure|cloud',
    roleAdjacent: 'devtools|developer tools|tooling|compilers?',
    roleSystems: 'systems? software|distributed systems?|low[- ]level',
  },
  // Wording for the JD match breakdown.
  roleLabels: {
    primary: 'Backend services',
    secondary: 'Platform / infrastructure',
    adjacent: 'Developer tools',
    systems: 'Systems software with backend work',
    work: 'backend',
  },
};

/** Settings that may go into the browser bundle (paths stay on this PC). */
export const BROWSER_KEYS = ['displayName', 'graduation', 'payFloor', 'payTarget', 'maxYears', 'homeZone', 'keywords', 'roleLabels'];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
const str = (v, d) => (typeof v === 'string' && v.trim() ? v.trim() : d);

function validZone(z) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: z });
    return true;
  } catch {
    return false;
  }
}

function validRegex(src) {
  try {
    new RegExp(src, 'i');
    return true;
  } catch {
    return false;
  }
}

/** DEFAULTS with every valid value from `raw` on top. Never throws. */
export function resolveConfig(raw) {
  const c = isObj(raw) ? raw : {};
  const kw = isObj(c.keywords) ? c.keywords : {};
  const labels = isObj(c.roleLabels) ? c.roleLabels : {};
  return {
    displayName: str(c.displayName, DEFAULTS.displayName),
    graduation: typeof c.graduation === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(c.graduation) ? c.graduation : DEFAULTS.graduation,
    payFloor: num(c.payFloor, DEFAULTS.payFloor),
    payTarget: num(c.payTarget, DEFAULTS.payTarget),
    maxYears: num(c.maxYears, DEFAULTS.maxYears),
    homeZone: typeof c.homeZone === 'string' && validZone(c.homeZone) ? c.homeZone : DEFAULTS.homeZone,
    careerOpsDir: str(c.careerOpsDir, DEFAULTS.careerOpsDir),
    jobBotFeed: str(c.jobBotFeed, DEFAULTS.jobBotFeed),
    keywords: Object.fromEntries(
      Object.entries(DEFAULTS.keywords).map(([k, d]) => [k, typeof kw[k] === 'string' && kw[k] && validRegex(kw[k]) ? kw[k] : d])
    ),
    roleLabels: Object.fromEntries(Object.entries(DEFAULTS.roleLabels).map(([k, d]) => [k, str(labels[k], d)])),
  };
}

/** Only the keys the browser needs. */
export const browserConfig = (raw) => {
  const all = resolveConfig(raw);
  return Object.fromEntries(BROWSER_KEYS.map((k) => [k, all[k]]));
};

/* global __MOMENTUM_CONFIG__ */
const injected = typeof __MOMENTUM_CONFIG__ !== 'undefined' ? __MOMENTUM_CONFIG__ : globalThis.__MOMENTUM_CONFIG__;

/** The settings in use. */
export const config = resolveConfig(injected);

/** Case-insensitive RegExp for one keyword list. */
export const keywordRe = (name, flags = 'i') => new RegExp(config.keywords[name], flags);

/** "2027-08" -> "August 2027". */
export const graduationLabel = (ym = config.graduation) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
