/**
 * Posting checks shared by the career-ops sync (scripts/sync-career-ops.mjs) and the "Add a posting"
 * form in the app, so a link you add yourself gets the same freshness bands and warning flags.
 * Plain ESM with no imports so Node can load it directly.
 */

export const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

/* ---------- freshness (same bands as career-ops local/freshness-rank.mjs) ---------- */

const BANDS = [
  ['B1', '0-48 hours', (a) => a <= 2],
  ['B2', '3-7 days', (a) => a <= 7],
  ['B3', '8-14 days', (a) => a <= 14],
  ['B4', '15-30 days', (a) => a <= 30],
  ['B5', '31-60 days', (a) => a <= 60],
  ['B6', 'over 60 days', () => true],
];

function freshLabel(age, kind) {
  if (age == null) return 'age unknown';
  const t =
    age <= 0 ? 'Today' : age === 1 ? '1 day' : age < 14 ? `${age} days` : age < 60 ? `${Math.floor(age / 7)} weeks` : `${Math.floor(age / 30)} months`;
  return kind === 'first seen' ? `${t} · first seen` : t;
}

/** `today` is a local YYYY-MM-DD. */
export function computeFreshness(postedAt, firstSeen, today) {
  const date = postedAt || firstSeen || null;
  const kind = postedAt ? 'posted' : firstSeen ? 'first seen' : 'unknown';
  const age = date ? Math.max(0, dayDiff(date, today)) : null;
  const band = age == null ? ['U', 'age unknown'] : BANDS.find(([, , t]) => t(age));
  return { label: freshLabel(age, kind), band: band[0], bandLabel: band[1], ageDays: age, dateKind: kind, postedAt, firstSeen };
}

/* ---------- flags ---------- */

export const FLAG_RULES = [
  {
    id: 'export-control',
    label: 'Export control',
    re: /export[- ]?(control|licens)|\bITAR\b|\bEAR\b|U\.?S\.? person|security clearance/i,
  },
  {
    id: 'no-sponsorship',
    label: 'No sponsorship',
    re: /no[- ]sponsorship|not (?:offer|provide) sponsorship|without sponsorship|sponsorship (?:is )?not (?:available|offered|provided)|(?:will not|won't|cannot|can't|unable to|do(?:es)? not) (?:\w+ )?sponsor|unrestricted u\.?s\.? work auth|citizenship|permanent resident/i,
  },
  // "5+ years", "5-7 years", "10 yrs"; not the top of a range like "3-5 years".
  { id: 'years', label: '5+ yrs', re: /(?<!\d\s*[-–]\s*)\b(?:[5-9]|1\d)\s*\+?\s*(?:[-–]\s*\d+\s*)?(?:years|yrs)/i },
  { id: 'graduation', label: 'Graduation window', re: /graduation|graduating|rising senior|new (?:college )?grad\b/i },
];
const ASK_RECRUITER = new Set(['export-control', 'no-sponsorship', 'graduation']);

/** One flag per rule; its quote is the first snippet that matched. */
export function flagsFrom(snippets) {
  const flags = [];
  for (const rule of FLAG_RULES) {
    const hit = snippets.find((s) => s && rule.re.test(s));
    if (hit) flags.push({ id: rule.id, label: rule.label, quote: hit.trim(), askRecruiter: ASK_RECRUITER.has(rule.id) });
  }
  return flags;
}

// Equal-opportunity boilerplate ("without regard to ... citizenship status") isn't a sponsorship rule.
const BOILERPLATE = /without regard|regardless of|equal (?:employment )?opportunity|discriminat|protected (?:veteran|class|characteristic)/i;

/** Flags from a pasted job description: checked sentence by sentence so each quote is short. */
export function flagsFromText(text = '') {
  const sentences = String(text)
    // New sentence after ". " + capital, but not after initials like "U.S. persons".
    .split(/\r?\n+|(?<=[a-z0-9)][.!?;])\s+(?=[A-Z("])/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s && !BOILERPLATE.test(s));
  return flagsFrom(sentences).map((f) => (f.quote.length > 240 ? { ...f, quote: `${f.quote.slice(0, 237)}…` } : f));
}
