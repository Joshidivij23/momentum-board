#!/usr/bin/env node
/**
 * One-way sync: career-ops (read-only) -> this dashboard.
 *
 * Reads   ../career-ops/{reports,data,output,jds,config}
 * Writes  public/career-ops-feed.json, public/cv/*.pdf, public/reports/*.txt
 *         (and the same into dist/ when a build exists, so `npm run preview` picks it up)
 *
 * Nothing is ever written to career-ops. Paths and personal settings come from momentum.config.json
 * (see src/config.js); CAREER_OPS_DIR / JOB_BOT_FEED still override the paths.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { computeFreshness as freshnessOf, flagsFrom } from '../src/postingRules.js';
import { graduationLabel, resolveConfig } from '../src/config.js';
import { loadConfigFile } from './loadConfig.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = resolveConfig(loadConfigFile());
const CO = resolve(ROOT, process.env.CAREER_OPS_DIR ?? CONFIG.careerOpsDir);
const JOB_BOT_FEED = resolve(ROOT, process.env.JOB_BOT_FEED ?? CONFIG.jobBotFeed);
const OUT_DIRS = [join(ROOT, 'public'), join(ROOT, 'dist')].filter((d, i) => i === 0 || existsSync(d));

const GRADUATION = CONFIG.graduation; // YYYY-MM

const read = (rel) => {
  const p = join(CO, rel);
  return existsSync(p) ? readFileSync(p, 'utf8') : null;
};
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Same URL, different spelling: lowercase host, no trailing slash, no tracking params. */
export function urlKey(raw) {
  try {
    const u = new URL(String(raw).trim());
    const params = [...u.searchParams].filter(([k]) => !/^utm_|^ref$|^source$/i.test(k)).sort();
    const q = params.length ? '?' + params.map(([k, v]) => `${k}=${v}`).join('&') : '';
    const hash = /\d/.test(u.hash) ? u.hash : ''; // keep "#/8003878003"-style ids, drop anchors
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${q}${hash}`;
  } catch {
    return String(raw).trim().toLowerCase();
  }
}

function tsv(text) {
  if (!text) return [];
  const [head, ...lines] = text.split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
  const cols = head.split('\t');
  return lines.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [cols[i], v])));
}

/* ---------- your profile, for the dashboard's "JD match" score (src/jdScore.js) ---------- */

/**
 * Only what scoring needs: the Skills list, the work/project bullets (to tell proven skills from listed
 * ones) and your seniority/pay rules. No contact details.
 */
function parseProfile() {
  const cv = read('cv.md');
  if (!cv) return null;
  const lines = cv.split(/\r?\n/);
  // Body of a "## Name" section, up to the next "## " heading.
  const section = (name) => {
    const at = lines.findIndex((l) => l.startsWith(`## ${name}`));
    if (at === -1) return '';
    const end = lines.findIndex((l, i) => i > at && l.startsWith('## '));
    return lines.slice(at + 1, end === -1 ? undefined : end).join('\n');
  };
  const skills = section('Skills')
    .split('\n')
    .map((l) => l.replace(/^\s*-\s*\*\*[^*]+\*\*\s*/, ''))
    .flatMap((l) => l.split(/,(?![^(]*\))/))
    .map((x) => x.trim())
    .filter(Boolean);
  const evidence = [section('Work Experience'), section('Projects'), section('Achievements')].join('\n').trim();
  const rules = read('modes/_profile.md') ?? '';
  const yml = read('config/profile.yml') ?? '';
  const money = (re) => {
    const m = yml.match(re);
    return m ? Number(m[1]) * (/k/i.test(m[2] ?? '') ? 1000 : 1) : null;
  };
  return {
    skills,
    evidence,
    maxYears: Number(rules.match(/up to (\d+) years/i)?.[1] ?? CONFIG.maxYears),
    compFloor: money(/^\s*minimum:\s*"?\$?(\d+)(k)?/im) ?? CONFIG.payFloor,
    compTarget: money(/^\s*target_range:\s*"?\$?(\d+)(k)?/im) ?? CONFIG.payTarget,
    graduation: GRADUATION,
  };
}

/* ---------- job descriptions, for the dashboard's JD match score ---------- */

const JD_CACHE = join(ROOT, 'data', 'jd-cache.json'); // gitignored; never served
const JD_CAP = 20_000;
const JD_RETRY_DAYS = 3; // how long to wait before asking again for a posting that had no text

/** HTML job description -> plain text with one bullet or paragraph per line. */
function htmlToText(html) {
  return String(html)
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|h\d|ul|ol|li|tr)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&ndash;|&mdash;/g, '-')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

/**
 * Eightfold career sites (careers.<company>.com/careers/job?pid=…),
 * which career-ops' fetcher doesn't cover: their public job API returns the description.
 */
async function fetchEightfold(url) {
  const u = new URL(url);
  if (!/\/careers\/job/.test(u.pathname)) return null;
  const pid = u.searchParams.get('pid') ?? u.pathname.match(/\/careers\/job\/(\d+)/)?.[1];
  if (!pid) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(`${u.origin}/api/apply/v2/jobs/${pid}`, { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return null;
    const job = await res.json();
    const text = htmlToText(job.job_description ?? '');
    return text ? { text: [job.location && `Location: ${job.location}`, text].filter(Boolean).join('\n') } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Gives each pending posting its description text (feed job `description`), so the dashboard can
 * score it against your CV. Text comes from career-ops' own read-only ATS fetcher
 * (browser-extract.mjs fetchJdViaKnownApi: Greenhouse, Lever, Ashby, Workday...), which only reads
 * the job board's public API. Results are cached here, so each posting is fetched once.
 */
async function attachDescriptions(list) {
  const targets = list.filter((j) => j.status === 'pending' && j.url);
  // Links you added on the Postings page with no description pasted (read from the board file the
  // dashboard server keeps; never written to). Their text goes in feed.myDescriptions.
  const live = new Set(list.map((j) => j.key));
  const mine = [];
  try {
    const board = JSON.parse(readFileSync(join(ROOT, 'data', 'board-state.json'), 'utf8'));
    for (const p of board.myPostings ?? []) {
      if (p.key && p.url && !p.description && !live.has(p.key)) mine.push({ key: p.key, url: p.url });
    }
  } catch {
    /* no shared board yet */
  }
  const all = [...targets, ...mine];
  let cache = {};
  try {
    cache = JSON.parse(readFileSync(JD_CACHE, 'utf8'));
  } catch {
    /* first run */
  }
  let fetchJd = null;
  try {
    ({ fetchJdViaKnownApi: fetchJd } = await import(pathToFileURL(join(CO, 'browser-extract.mjs')).href));
  } catch (e) {
    console.warn(`! JD fetcher not available (${e.message}); using cached descriptions only`);
  }
  const now = Date.now();
  const due = all.filter((j) => {
    const c = cache[j.key];
    return (!c || (!c.text && now - (c.at ?? 0) > JD_RETRY_DAYS * 864e5));
  });
  let fetched = 0;
  const queue = [...due];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (queue.length) {
        const j = queue.shift();
        let text = '';
        try {
          const r = (await fetchEightfold(j.url)) || (fetchJd && (await fetchJd(j.url, JD_CAP, 15_000)));
          text = r?.text?.trim().length > 300 ? r.text.trim().slice(0, JD_CAP) : '';
        } catch {
          /* unreachable board: try again after JD_RETRY_DAYS */
        }
        cache[j.key] = { text, at: now };
        if (text) fetched++;
      }
    })
  );
  // Drop postings that are gone, then save.
  const keep = new Set(all.map((j) => j.key));
  for (const k of Object.keys(cache)) if (!keep.has(k)) delete cache[k];
  mkdirSync(dirname(JD_CACHE), { recursive: true });
  writeFileSync(JD_CACHE, JSON.stringify(cache));

  let have = 0;
  for (const j of targets) {
    const text = cache[j.key]?.text;
    if (text) {
      j.description = text;
      have++;
    }
  }
  const myDescriptions = {};
  for (const p of mine) if (cache[p.key]?.text) myDescriptions[p.key] = cache[p.key].text;
  return { have, total: targets.length, fetched, missed: targets.length - have, myDescriptions, mine: mine.length };
}

/* ---------- freshness + flags (shared with the app's "Add a posting", see src/postingRules.js) ---------- */

const computeFreshness = (postedAt, firstSeen) => freshnessOf(postedAt, firstSeen, today());

/** "New College Grad 2026" etc. when that is before your graduation (momentum.config.json). */
function gradWindowFromTitle(title) {
  const m = /new (?:college )?grad(?:uate)?\D{0,12}(20\d\d)/i.exec(title);
  if (m && `${m[1]}-12` < GRADUATION) return `Title targets ${m[1]} graduates; you graduate ${graduationLabel(GRADUATION)}`;
  return null;
}

/* ---------- career-ops sources ---------- */

function parseTracker() {
  const text = read('data/applications.md') ?? '';
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!/^\|\s*\d+\s*\|/.test(line)) continue;
    const c = line.split('|').slice(1, -1).map((s) => s.trim());
    const [num, date, company, role, score, status, pdf, report, notes] = c;
    const reportFile = /\(([^)]+)\)/.exec(report)?.[1];
    rows.push({
      num: Number(num), date, company, role, score: parseFloat(score) || null, status, pdf, notes,
      reportFile: reportFile ? basename(reportFile) : null,
      reportNum: /\[(\d+)\]/.exec(report)?.[1] ?? null,
      postedAt: /posted:\s*(\d{4}-\d{2}-\d{2})/.exec(notes)?.[1] ?? null,
    });
  }
  return rows;
}

const yamlScalar = (block, key) => {
  const m = new RegExp(`^${key}:\\s*(.*)$`, 'm').exec(block);
  if (!m) return null;
  const v = m[1].trim();
  return v === 'null' || v === '' ? null : v.replace(/^"(.*)"$/, '$1');
};
const yamlList = (block, key) => {
  const m = new RegExp(`^${key}:\\s*(\\[\\])?\\s*$((?:\\n  - .*)*)`, 'm').exec(block);
  if (!m || m[1]) return [];
  return m[2].split('\n').filter(Boolean).map((l) => l.replace(/^\s*-\s*/, '').replace(/^"(.*)"$/, '$1'));
};
const section = (md, heading) => {
  const i = md.indexOf(`\n## ${heading}`);
  if (i === -1) return null;
  const rest = md.slice(i + 1);
  const end = rest.indexOf('\n## ', 4);
  return (end === -1 ? rest : rest.slice(0, end)).replace(/^## .*\n/, '').trim();
};

function parseReport(file) {
  const md = read(`reports/${file}`);
  if (!md) return null;
  const head = (k) => new RegExp(`^\\*\\*${k}:\\*\\*\\s*(.+)$`, 'm').exec(md)?.[1].trim() ?? null;
  const yaml = /## Machine Summary\s+```yaml\n([\s\S]*?)```/.exec(md)?.[1] ?? '';
  const jdSignals = [...yaml.matchAll(/jd_signal:\s*"(.*)"/g)].map((m) => m[1]);

  let cover = section(md, 'Cover Letter Draft');
  if (cover) {
    cover = cover
      .split('\n')
      .filter((l) => !/^> (Draft generated|Gaps flagged below)|^\*Run `\/career-ops cover/.test(l))
      .join('\n')
      .replace(/^\s*---\s*\n/, '')
      .replace(/\n---\s*$/, '')
      .trim();
  }
  return {
    url: head('URL'),
    score: parseFloat(head('Score')) || null,
    decision: yamlScalar(yaml, 'final_decision') ?? head('Decision'),
    workAuth: yamlScalar(yaml, 'work_auth'),
    location: yamlScalar(yaml, 'posting_location'),
    comp: yamlScalar(yaml, 'advertised_comp'),
    nextAction: yamlScalar(yaml, 'next_action'),
    verdict: /^\*\*(Apply|Skip|Hold|Maybe)[^*]*\.\*\*\s*(.+)$/m.exec(md)?.[0].replace(/\*\*/g, '') ?? null,
    hardStops: yamlList(yaml, 'hard_stops'),
    discardReasons: yamlList(yaml, 'discard_reasons'),
    gaps: [...yamlList(yaml, 'soft_gaps'), ...yamlList(yaml, 'confidence_gaps')],
    gapsFlagged: /\*\*Gaps flagged:\*\*\s*\n?(.+)/.exec(md)?.[1].trim() ?? null,
    jdSignals,
    cover,
  };
}

function parsePipeline() {
  const text = read('data/pipeline.md') ?? '';
  const pending = [];
  const processed = [];
  for (const line of text.split(/\r?\n/)) {
    let m = /^- \[ \] (\S+)(.*)$/.exec(line);
    if (m) {
      const parts = m[2].split(' | ').map((s) => s.trim()).filter(Boolean);
      const get = (re) => parts.find((p) => re.test(p));
      const rank = get(/^rank:/);
      pending.push({
        url: m[1],
        company: parts[0] ?? null,
        title: parts[1] ?? null,
        location: parts[2] && !/^(posted|rank):|^⚠/.test(parts[2]) ? parts[2] : null,
        postedAt: /posted:\s*(\d{4}-\d{2}-\d{2})/.exec(get(/^posted:/) ?? '')?.[1] ?? null,
        rank: rank ? parseFloat(rank.slice(5)) : null,
        rankNote: rank ? rank.replace(/^rank:\s*[\d.]+\/5\s*—\s*/, '') : null,
        warnings: parts.filter((p) => p.startsWith('⚠')).map((p) => p.replace(/^⚠\s*/, '')),
      });
      continue;
    }
    m = /^- \[x\] #(\d+) \| (\S+)/.exec(line);
    if (m) processed.push({ reportNum: m[1], url: m[2] });
  }
  return { pending, processed };
}

function parseDiscards() {
  const text = read('data/discard.log') ?? '';
  return text
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [at, url, reason = ''] = l.split('\t');
      return { at, url, reason, quote: /"([^"]+)"/.exec(reason)?.[1] ?? null };
    })
    .filter((d) => /^hard reject/i.test(d.reason));
}

function parseAnswers() {
  const text = read('config/answers.md');
  if (text == null) return { found: false, path: 'config/answers.md', notes: [], sections: [] };
  const SENSITIVE_SECTION = /work authori[sz]ation|demographic|eeo/i;
  const SENSITIVE_ITEM = /sponsor|export|itar|u\.s\. person|citizen|clearance|visa|authori[sz]ed to work|permanent resident|eeo|self-identify/i;
  const notes = [];
  const sections = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('## ')) {
      cur = { title: line.slice(3), sensitive: SENSITIVE_SECTION.test(line), items: [] };
      sections.push(cur);
    } else if (line.startsWith('#')) {
      notes.push(line.replace(/^#+\s*/, ''));
    } else if (cur) {
      const body = line.replace(/^-\s+/, '');
      const m = /^([^:]{1,90}?):\s+(.+)$/.exec(body);
      const item = m ? { q: m[1], a: m[2] } : { q: null, a: body };
      item.sensitive = cur.sensitive || SENSITIVE_ITEM.test(body);
      cur.items.push(item);
    }
  }
  return { found: true, path: 'config/answers.md', notes, sections };
}

function cvIndex() {
  const byReport = {};
  for (const r of tsv(read('data/pdf-index.tsv'))) {
    const num = r['# report'] ?? r.report;
    if (num && r.pdf) byReport[num] = basename(r.pdf);
  }
  const outDir = join(CO, 'output');
  if (existsSync(outDir)) {
    for (const f of readdirSync(outDir)) {
      const num = /-(\d{3})-.*\.pdf$/i.exec(f)?.[1];
      if (num && !byReport[num]) byReport[num] = f;
    }
  }
  return byReport;
}

/* ---------- output helpers ---------- */

function syncDir(sub, files) {
  // files: [{ from: absPath, name }]
  for (const out of OUT_DIRS) {
    const dir = join(out, sub);
    mkdirSync(dir, { recursive: true });
    const keep = new Set(files.map((f) => f.name));
    for (const f of readdirSync(dir)) if (!keep.has(f)) rmSync(join(dir, f));
    for (const f of files) copyFileSync(f.from, join(dir, f.name));
  }
}

/* ---------- build ---------- */

async function main() {
  if (!existsSync(CO)) throw new Error(`career-ops not found at ${CO}`);

  const history = new Map(tsv(read('data/scan-history.tsv')).map((r) => [urlKey(r.url), r]));
  const freshness = new Map(tsv(read('data/freshness.tsv')).map((r) => [urlKey(r.url), r]));
  const tracker = parseTracker();
  const { pending, processed } = parsePipeline();
  const discards = parseDiscards();
  const cvs = cvIndex();
  const jobs = new Map(); // urlKey -> job (first writer wins: tracker > discard > pipeline)

  const fresh = (url, postedAt) => {
    const k = urlKey(url);
    const f = freshness.get(k);
    const firstSeen = f?.first_seen || history.get(k)?.first_seen || null;
    if (f && f.band !== 'U') {
      return { label: f.fresh, band: f.band, bandLabel: null, ageDays: f.age_days === '' ? null : Number(f.age_days), dateKind: f.date_kind, postedAt: f.date_used || postedAt || null, firstSeen };
    }
    return computeFreshness(postedAt || history.get(k)?.posted_at || null, firstSeen);
  };
  const sourceOf = (url) => {
    const p = history.get(urlKey(url))?.portal?.replace(/-api$/, '');
    if (p) return p;
    try {
      const h = new URL(url).hostname;
      return /greenhouse/.test(h) ? 'greenhouse' : /ashbyhq/.test(h) ? 'ashby' : /lever\.co/.test(h) ? 'lever' : /myworkdayjobs/.test(h) ? 'workday' : h;
    } catch {
      return 'other';
    }
  };

  // 1. Evaluated / applied roles: tracker row + report.
  const reportFiles = existsSync(join(CO, 'reports')) ? readdirSync(join(CO, 'reports')).filter((f) => /^\d{3}-.*\.md$/.test(f)) : [];
  const reportsOut = [];
  for (const row of tracker) {
    const file = row.reportFile ?? reportFiles.find((f) => f.startsWith(`${String(row.num).padStart(3, '0')}-`));
    const rep = file ? parseReport(file) : null;
    const url = rep?.url ?? processed.find((p) => p.reportNum === row.reportNum)?.url;
    if (!url) continue;
    const key = urlKey(url);
    if (jobs.has(key)) continue;

    const st = row.status.toLowerCase();
    const hardStop = rep?.hardStops?.[0] ?? rep?.discardReasons?.[0] ?? null;
    let status = /applied|responded|interview|offer|rejected/.test(st) ? 'applied' : /skip|discard|no aplicar/.test(st) ? 'skipped' : 'evaluated';
    if (hardStop && status === 'evaluated') status = 'skipped';

    const flags = flagsFrom([...(rep?.hardStops ?? []), row.notes, rep?.gapsFlagged, ...(rep?.gaps ?? [])]);
    const gradSignal = rep?.jdSignals.find((s) => /graduat/i.test(s));
    const grad = flags.find((f) => f.id === 'graduation');
    if (grad && gradSignal) grad.quote = `JD: "${gradSignal}" — ${grad.quote}`;
    const titleGrad = gradWindowFromTitle(row.role);
    if (titleGrad && !flags.some((f) => f.id === 'graduation')) flags.push({ id: 'graduation', label: 'Graduation window', quote: titleGrad, askRecruiter: true });

    const num = (row.reportNum ?? file?.slice(0, 3)) || null;
    if (file) reportsOut.push({ from: join(CO, 'reports', file), name: file.replace(/\.md$/, '.txt') });
    const cv = num && cvs[num] && existsSync(join(CO, 'output', cvs[num])) ? cvs[num] : null;

    jobs.set(key, {
      key, company: row.company, title: row.role, url, location: rep?.location ?? null, source: sourceOf(url),
      score: rep?.score ?? row.score, scoreKind: 'evaluation', decision: rep?.decision ?? null, status,
      freshness: fresh(url, row.postedAt), flags,
      hardReject: status === 'skipped' && hardStop ? { reason: 'Hard stop in evaluation', quote: hardStop } : null,
      trackerNum: row.num, trackerStatus: row.status, evaluatedAt: row.date,
      reportNum: num, reportPath: file ? `reports/${file.replace(/\.md$/, '.txt')}` : null, reportSource: file ? `career-ops/reports/${file}` : null,
      cvFile: cv ? `cv/${cv}` : null, coverLetter: rep?.cover ?? null,
      verdict: rep?.verdict ?? null, nextAction: rep?.nextAction ?? null, comp: rep?.comp ?? null, notes: row.notes,
    });
  }

  // 2. Hard rejects from the scanner's discard log.
  for (const d of discards) {
    const key = urlKey(d.url);
    if (jobs.has(key)) continue;
    const h = history.get(key);
    jobs.set(key, {
      key, company: h?.company ?? null, title: h?.title ?? d.url, url: d.url, location: h?.location ?? null, source: sourceOf(d.url),
      score: null, scoreKind: null, decision: 'Hard reject', status: 'skipped',
      freshness: fresh(d.url, h?.posted_at || null), flags: flagsFrom([d.reason]),
      hardReject: { reason: d.reason.replace(/:\s*".*"$/, '').replace(/^hard reject:\s*/i, ''), quote: d.quote ?? d.reason },
      reportNum: null, reportPath: null, cvFile: null, coverLetter: null,
    });
  }

  // 3. Pending URLs waiting for evaluation.
  for (const p of pending) {
    const key = urlKey(p.url);
    if (jobs.has(key)) continue;
    const f = freshness.get(key);
    const flags = flagsFrom(p.warnings);
    const titleGrad = gradWindowFromTitle(p.title ?? '');
    if (titleGrad) flags.push({ id: 'graduation', label: 'Graduation window', quote: titleGrad, askRecruiter: true });
    jobs.set(key, {
      key, company: p.company, title: p.title, url: p.url, location: p.location, source: sourceOf(p.url),
      score: p.rank ?? (f?.fit ? Number(f.fit) : null), scoreKind: p.rank != null || f?.fit ? 'pre-screen' : null,
      decision: null, status: 'pending', freshness: fresh(p.url, p.postedAt), flags, hardReject: null,
      rankNote: p.rankNote, reportNum: null, reportPath: null, cvFile: null, coverLetter: null,
    });
  }

  // Dedupe against job-bot: career-ops wins; just record the overlap.
  let jobBotKeys = new Set();
  if (existsSync(JOB_BOT_FEED)) {
    try {
      const jb = JSON.parse(readFileSync(JOB_BOT_FEED, 'utf8'));
      jobBotKeys = new Set((jb.cards ?? []).filter((c) => c.url).map((c) => urlKey(c.url)));
    } catch (e) {
      console.warn(`! could not read job-bot feed: ${e.message}`);
    }
  }
  const list = [...jobs.values()];
  for (const j of list) j.alsoInJobBot = jobBotKeys.has(j.key);
  const jd = await attachDescriptions(list);

  const cvFiles = [...new Set(list.map((j) => j.cvFile).filter(Boolean))].map((p) => ({ from: join(CO, 'output', basename(p)), name: basename(p) }));
  syncDir('cv', cvFiles);
  syncDir('reports', reportsOut);

  const count = (s) => list.filter((j) => j.status === s).length;
  const feed = {
    profile: parseProfile(),
    generatedAt: new Date().toISOString(),
    source: 'career-ops',
    graduation: GRADUATION,
    counts: { total: list.length, evaluated: count('evaluated'), applied: count('applied'), pending: count('pending'), skipped: count('skipped'), alsoInJobBot: list.filter((j) => j.alsoInJobBot).length },
    answers: parseAnswers(),
    myDescriptions: jd.myDescriptions,
    jobs: list,
  };
  for (const out of OUT_DIRS) writeFileSync(join(out, 'career-ops-feed.json'), JSON.stringify(feed, null, 2));

  console.log(`career-ops sync -> ${OUT_DIRS.map((d) => basename(d)).join(', ')}`);
  console.log(`  ${JSON.stringify(feed.counts)}`);
  if (jd.mine) console.log(`  your postings: ${Object.keys(jd.myDescriptions).length}/${jd.mine} descriptions fetched from their links`);
  console.log(`  job descriptions: ${jd.have}/${jd.total} postings (${jd.fetched} fetched now${jd.missed ? `, ${jd.missed} not on a supported job board` : ''})`);
  console.log(`  ${cvFiles.length} tailored CV(s), ${reportsOut.length} report(s), answer bank ${feed.answers.found ? 'found' : 'NOT FOUND'}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
