/**
 * Deadline planner logic: parsing (paste box + import box), time zones, weekly repeats, duplicate checks
 * and .ics export. Plain ESM with no React and no network, so Node can test it directly.
 *
 * A saved deadline (board state `deadlines`, synced like cards):
 *   { id, title, course, dueAt, allDay, dueDate, originalTimezone, displayTimezone, type, status,
 *     source, notes, recurrence: { freq: 'none' } | { freq: 'weekly', weekday: 0-6, until: 'YYYY-MM-DD' | '' },
 *     doneDates: [], createdAt }
 * dueAt is an ISO instant (UTC). dueDate is the calendar day in the original zone. allDay means no time was
 * given: the item belongs to that day, and dueAt is 11:59 PM there only so lists sort sensibly.
 *
 * Rule: dates are never invented. Anything inferred (no year, weekday only, am/pm unclear) is flagged
 * "needs review"; no date at all leaves the date empty.
 */

import { config } from './config.js';

// Your home time zone (momentum.config.json homeZone).
export const HOME_ZONE = config.homeZone;

export const ZONES = [
  { id: 'America/Chicago', short: 'CT', label: 'Central (CT)' },
  { id: 'America/New_York', short: 'ET', label: 'Eastern (ET)' },
  { id: 'America/Denver', short: 'MT', label: 'Mountain (MT)' },
  { id: 'America/Los_Angeles', short: 'PT', label: 'Pacific (PT)' },
  { id: 'UTC', short: 'UTC', label: 'UTC' },
];
export const zoneShort = (id) => ZONES.find((z) => z.id === id)?.short ?? id;

export const DEADLINE_TYPES = ['assignment', 'forum', 'exam', 'errand', 'other'];
export const STATUSES = ['todo', 'doing', 'done'];
export const STATUS_LABEL = { todo: 'To do', doing: 'Doing', done: 'Done' };
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const DAY = 864e5;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_RE = '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const WD_RE = '(sun|mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat)(?:day|sday|nesday|rsday|urday|s)?';

/* ---------- time zones (Intl only) ---------- */

const fmtCache = new Map();
function partsIn(ts, tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    fmtCache.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return {
    y: +p.year,
    m: +p.month,
    d: +p.day,
    h: +p.hour % 24,
    mi: +p.minute,
    s: +p.second,
    wd: WEEKDAYS.indexOf(p.weekday),
  };
}

const offsetAt = (ts, tz) => {
  const p = partsIn(ts, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ts / 1000) * 1000;
};

/** Wall-clock time in `tz` -> epoch ms. */
export function zonedToUtc(y, m, d, h, mi, tz) {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - offsetAt(guess, tz);
  t = guess - offsetAt(t, tz); // second pass settles DST edges
  return t;
}

export const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const parseYmd = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? '');
  return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
};
export const dateIn = (ts, tz) => {
  const p = partsIn(ts, tz);
  return ymd(p.y, p.m, p.d);
};
export const timeIn = (ts, tz) => {
  const p = partsIn(ts, tz);
  return `${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`;
};
/** Calendar arithmetic on YYYY-MM-DD strings (zone independent). */
export function addDays(dateStr, n) {
  const p = parseYmd(dateStr);
  const t = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
export const weekdayOf = (dateStr) => {
  const p = parseYmd(dateStr);
  return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
};
const validDate = (y, m, d) => {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

/** "ET", "Eastern", "EST", "America/New_York" -> IANA id, or null. */
export function zoneFrom(text) {
  if (!text) return null;
  const t = String(text).trim();
  if (ZONES.some((z) => z.id === t)) return t;
  const u = t.toUpperCase().replace(/\./g, '');
  if (/^(ET|EST|EDT|EASTERN)( TIME)?$/.test(u)) return 'America/New_York';
  if (/^(CT|CST|CDT|CENTRAL)( TIME)?$/.test(u)) return 'America/Chicago';
  if (/^(MT|MST|MDT|MOUNTAIN)( TIME)?$/.test(u)) return 'America/Denver';
  if (/^(PT|PST|PDT|PACIFIC)( TIME)?$/.test(u)) return 'America/Los_Angeles';
  if (/^(UTC|GMT|Z)$/.test(u)) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: t });
    return t; // any other valid IANA zone
  } catch {
    return null;
  }
}

/* ---------- parsing one line ---------- */

function cut(state, match) {
  if (!match) return;
  state.rest = state.rest.slice(0, match.index) + ' ' + state.rest.slice(match.index + match[0].length);
}

function guessType(text) {
  const t = text.toLowerCase();
  if (/\b(exam|quiz|midterm|final|test)\b/.test(t)) return 'exam';
  if (/\b(forum|discussion|post|reply|replies|respond|response|peer)\b/.test(t)) return 'forum';
  if (/\b(assignment|hw|homework|project|lab|essay|paper|report|submit|submission|problem set|pset|worksheet|reading|module|presentation)\b/.test(t))
    return 'assignment';
  if (/\b(pay|buy|pick up|pickup|call|book|appointment|renew|bank|rent|groceries|dmv|pharmacy|doctor|dentist|bill|return|mail|fafsa|form)\b/.test(t))
    return 'errand';
  return 'other';
}

const COURSE_RE = /\b([A-Z]{2,5})[\s-]?(\d{3,4}[A-Z]?)\b(?![-/.:]\d)/;

/**
 * Parse one line of text into a draft.
 * ctx: { now, zone (default zone for times), course (heading carried from a line above) }
 */
export function parseLine(line, ctx = {}) {
  const now = ctx.now ?? Date.now();
  const homeZone = ctx.displayZone ?? HOME_ZONE;
  const flags = []; // needs review
  const notes = []; // gentle assumptions
  const raw = line.replace(/^\s*(?:[-*•·–—>]+|\d+[.)]|\[[ xX]?\])\s*/, '').trim();
  const s = { rest: ` ${raw} ` };
  const today = dateIn(now, homeZone);
  const thisYear = +today.slice(0, 4);

  // course: explicit code like "EX 101" / "CS101"
  let course = ctx.course ?? '';
  const cm = COURSE_RE.exec(s.rest);
  if (cm && !/^(ET|CT|PT|MT|EST|CST|PST|AM|PM|UTC)$/.test(cm[1])) {
    course = `${cm[1]} ${cm[2]}`;
    cut(s, cm);
  }

  // zone
  let zone = null;
  // short codes only in capitals ("ET", "CST"); "et al." or "5 pt" stay words. Full names in any case.
  const zm = /\b(ET|EST|EDT|CT|CST|CDT|MT|MST|MDT|PT|PST|PDT|UTC|GMT)\b/.exec(s.rest) ?? /\b(eastern|central|mountain|pacific)(?:\s+time)?\b/i.exec(s.rest);
  if (zm) {
    zone = zoneFrom(zm[1]);
    cut(s, zm);
  }

  // recurrence: "every Sunday", "each Tue", "Sundays", "weekly on Sun"
  let recurrence = { freq: 'none' };
  const rm =
    new RegExp(`\\b(?:every|each)\\s+${WD_RE}\\b`, 'i').exec(s.rest) ??
    new RegExp(`\\bweekly(?:\\s+on)?\\s+${WD_RE}\\b`, 'i').exec(s.rest) ??
    new RegExp(`\\b(sun|mon|tues|tue|wednes|wed|thurs|thu|fri|satur|sat)days\\b`, 'i').exec(s.rest);
  let weekday = null;
  if (rm) {
    weekday = wdIndex(rm[1]);
    recurrence = { freq: 'weekly', weekday, until: '' };
    cut(s, rm);
  } else if (/\bweekly\b/i.test(s.rest)) {
    recurrence = { freq: 'weekly', weekday: null, until: '' };
    cut(s, /\bweekly\b/i.exec(s.rest));
  }

  // time
  let time = null; // { h, mi }
  let tm;
  if ((tm = /\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|a|p)(?![a-z])/i.exec(s.rest))) {
    let h = +tm[1];
    const mi = tm[2] ? +tm[2] : 0;
    const pm = /^p/i.test(tm[3]);
    if (h >= 1 && h <= 12 && mi < 60) {
      if (h === 12) h = pm ? 12 : 0;
      else if (pm) h += 12;
      time = { h, mi };
    } else flags.push(`couldn't read the time "${tm[0].trim()}"`);
    cut(s, tm);
  } else if ((tm = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(s.rest))) {
    const h = +tm[1];
    time = { h, mi: +tm[2] };
    if (h >= 1 && h <= 11) flags.push(`"${tm[0]}" has no am/pm, read as ${h}:${tm[2]} AM`);
    cut(s, tm);
  } else if ((tm = /\bnoon\b/i.exec(s.rest))) {
    time = { h: 12, mi: 0 };
    cut(s, tm);
  } else if ((tm = /\bmidnight\b/i.exec(s.rest))) {
    time = { h: 23, mi: 59 };
    flags.push('"midnight" read as 11:59 PM that day');
    cut(s, tm);
  } else if ((tm = /\b(eod|end of (the )?day)\b/i.exec(s.rest))) {
    time = { h: 23, mi: 59 };
    notes.push('end of day read as 11:59 PM');
    cut(s, tm);
  } else if ((tm = /\bat\s+(\d{1,2})\b(?!\s*[/.-]\d)/i.exec(s.rest))) {
    flags.push(`"${tm[0].trim()}" has no am/pm`);
    cut(s, tm);
  }

  // date
  let date = null;
  let noYear = false;
  let dm;
  let mentionedWeekday = null;
  if ((dm = /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/.exec(s.rest))) {
    if (validDate(+dm[1], +dm[2], +dm[3])) date = ymd(+dm[1], +dm[2], +dm[3]);
    else flags.push(`"${dm[0]}" isn't a real date`);
    cut(s, dm);
  } else if ((dm = new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d{2}))?`, 'i').exec(s.rest))) {
    date = monthDay(MONTHS.indexOf(dm[1].slice(0, 3).toLowerCase()) + 1, +dm[2], dm[3] && +dm[3], dm[0]);
    cut(s, dm);
  } else if ((dm = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}(?:,?\\s+(20\\d{2}))?`, 'i').exec(s.rest))) {
    date = monthDay(MONTHS.indexOf(dm[2].slice(0, 3).toLowerCase()) + 1, +dm[1], dm[3] && +dm[3], dm[0]);
    cut(s, dm);
  } else if ((dm = /\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2}|\d{4}))?\b/.exec(s.rest))) {
    let a = +dm[1];
    let b = +dm[2];
    let y = dm[3] ? +dm[3] : null;
    if (y !== null && y < 100) y += 2000;
    if (a > 12 && b <= 12) {
      [a, b] = [b, a];
      flags.push(`"${dm[0]}" read as day/month`);
    }
    date = monthDay(a, b, y, dm[0]);
    cut(s, dm);
  } else if ((dm = /\b(today|tonight)\b/i.exec(s.rest))) {
    date = dateIn(ctx.sourceNow ?? now, homeZone);
    if (/tonight/i.test(dm[1]) && !time) notes.push('"tonight" has no time, kept as all day');
    if (ctx.relativeWarn) flags.push(`"${dm[1]}" depends on when this was written`);
    cut(s, dm);
  } else if ((dm = /\b(tomorrow|tmrw|tmr)\b/i.exec(s.rest))) {
    date = addDays(dateIn(ctx.sourceNow ?? now, homeZone), 1);
    if (ctx.relativeWarn) flags.push(`"${dm[1]}" depends on when this was written`);
    cut(s, dm);
  }

  // a weekday on its own ("Sun", "due Tue") or alongside a date (used as a check)
  const wm = new RegExp(`\\b(?:(next|this)\\s+)?${WD_RE}\\b\\.?`, 'i').exec(s.rest);
  if (wm) {
    const idx = wdIndex(wm[2]);
    // "sat"/"sun"/"wed" in lower case inside a sentence can be words; trust them only when capitalised or with "due/by/on/next"
    const trusted = /^[A-Z]/.test(wm[2]) || /\b(due|by|on|next|this|before)\s*$/i.test(s.rest.slice(0, wm.index)) || wm[1];
    if (idx !== null && trusted) {
      mentionedWeekday = idx;
      cut(s, wm);
      if (!date && recurrence.freq === 'none') {
        let n = (idx - weekdayOf(today) + 7) % 7;
        if (wm[1] && /next/i.test(wm[1]) && n === 0) n = 7;
        date = addDays(today, n);
        flags.push(`weekday only: assumed ${WEEKDAYS[idx]} ${shortDate(date)}`);
      }
    }
  }

  if (recurrence.freq === 'weekly') {
    if (recurrence.weekday === null) recurrence.weekday = mentionedWeekday ?? (date ? weekdayOf(date) : null);
    if (recurrence.weekday === null) {
      flags.push('repeats weekly, but no weekday given');
      recurrence = { freq: 'none' };
    } else if (!date) {
      date = addDays(today, (recurrence.weekday - weekdayOf(today) + 7) % 7);
      notes.push(`repeats every ${WEEKDAYS[recurrence.weekday]}, starting ${shortDate(date)}`);
    } else if (weekdayOf(date) !== recurrence.weekday) {
      flags.push(`${shortDate(date)} isn't a ${WEEKDAYS[recurrence.weekday]}`);
    }
  } else if (date && mentionedWeekday !== null && weekdayOf(date) !== mentionedWeekday) {
    flags.push(`${shortDate(date)} is a ${WEEKDAYS[weekdayOf(date)]}, not ${WEEKDAYS[mentionedWeekday]}`);
  }

  if (!date) flags.push('no date found');
  if (noYear && date) flags.push(`no year: assumed ${date.slice(0, 4)}`);
  if (time && !zone) {
    zone = ctx.zone ?? homeZone;
    notes.push(`no time zone: using ${zoneShort(zone)}`);
  }
  zone = zone ?? ctx.zone ?? homeZone;

  // title: what's left once dates, times and zones are taken out
  let title = s.rest
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/(?:^|\s)(?:due|by|at|on|before|@)(?=\s*(?:[-–—:,|]|$))/gi, ' ')
    .replace(/^[\s\-–—:,;|@]+|[\s\-–—:,;|@]+$/g, '')
    .replace(/\s+(?:due|by|at|on|before|@)$/i, '')
    .replace(/^(?:due|by)\s+/i, '')
    .trim();
  if (!title) {
    flags.push('no title');
    title = '';
  }

  return draft({
    title,
    course,
    date,
    time,
    zone,
    type: guessType(raw),
    notes: '',
    recurrence,
    flags,
    hints: notes,
    raw,
  });

  function monthDay(m, d, y, text) {
    if (y) {
      if (validDate(y, m, d)) return ymd(y, m, d);
      flags.push(`"${text.trim()}" isn't a real date`);
      return null;
    }
    // no year: the next time this day comes round (today counts)
    for (const yy of [thisYear, thisYear + 1]) {
      if (validDate(yy, m, d) && ymd(yy, m, d) >= today) {
        noYear = true;
        return ymd(yy, m, d);
      }
    }
    flags.push(`"${text.trim()}" isn't a real date`);
    return null;
  }
}

function wdIndex(word) {
  const w = word.toLowerCase().slice(0, 3);
  const i = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(w);
  return i === -1 ? null : i;
}

export const shortDate = (dateStr) => {
  const p = parseYmd(dateStr);
  if (!p) return '';
  return `${MONTHS[p.m - 1][0].toUpperCase()}${MONTHS[p.m - 1].slice(1)} ${p.d}`;
};

let draftSeq = 0;
/** Review-table row. `time` is "HH:MM" or "" (all day). */
function draft({ title, course, date, time, zone, type, notes, recurrence, flags, hints, raw, ...extra }) {
  return {
    rowId: `r${Date.now().toString(36)}${(draftSeq++).toString(36)}`,
    title,
    course: course ?? '',
    date: date ?? '',
    time: time ? `${String(time.h).padStart(2, '0')}:${String(time.mi).padStart(2, '0')}` : '',
    zone: zone ?? HOME_ZONE,
    type: DEADLINE_TYPES.includes(type) ? type : 'other',
    notes: notes ?? '',
    recurrence: recurrence ?? { freq: 'none' },
    flags: [...new Set(flags ?? [])],
    hints: [...new Set(hints ?? [])],
    raw: raw ?? '',
    ...extra,
  };
}

/* ---------- paste box: messy text ---------- */

/**
 * Each non-empty line becomes a row. A short line ending in ":" with no date ("EX 101:") is a heading:
 * its course applies to the lines under it.
 */
export function parsePasted(text, ctx = {}) {
  const rows = [];
  let heading = '';
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    if (/:\s*$/.test(t) && t.length <= 60 && !/\d{1,2}[/:.]\d/.test(t) && !new RegExp(MONTH_RE, 'i').test(t)) {
      const name = t.replace(/:\s*$/, '').replace(/^[\s\-*•#]+/, '').trim();
      const cm = COURSE_RE.exec(name);
      heading = cm ? `${cm[1]} ${cm[2]}` : name;
      continue;
    }
    rows.push({ ...parseLine(t, { ...ctx, course: heading || undefined }), source: 'pasted' });
  }
  return rows;
}

/* ---------- import box: line format or JSON ---------- */

export const LINE_FORMAT = 'Title | Course | Due date/time | Zone | Notes';

/** What to send to Claude chat together with a photo of handwritten notes. */
export const PHOTO_PROMPT = `Read the handwritten notes in this photo and list every deadline, task or errand.
Reply with ONLY lines in this format, one item per line, no other text:
Title | Course | Due date/time | Zone | Notes

Rules:
- Copy dates and times exactly as written (e.g. "Sun", "11/22", "Dec 11", "11:55pm"). Do not add a year, weekday or time that is not on the page.
- Leave a cell empty if that information is not on the page. Zone only if written (ET, CT, MT or PT).
- If something repeats (e.g. "every Sunday"), write that in the date cell.
- A heading above a group of bullets (like a course name) goes in the Course cell of each bullet under it.
- If you cannot read a word, date or time clearly, write your best reading followed by "?" and start Notes with "CHECK:" saying what is unclear.
- Include crossed-out items too, with "crossed out" in Notes. Write "done" in Notes for items that are checked off.
- Never invent, merge or drop items.
- If part of the photo is too blurry, dark, angled or cropped to read, do not guess past what is legible: add one last line starting "PHOTO:" saying what to retake.`;

/** PHOTO_PROMPT plus the user's own shorthand notes (course nicknames, letters they write ambiguously). */
export function photoPrompt(glossary = '') {
  const g = String(glossary ?? '').trim();
  return g ? `${PHOTO_PROMPT}\n\nMy handwriting and shorthand:\n${g}` : PHOTO_PROMPT;
}

/** The handwritten sample (shown as a drawing) and the reply Claude would give for it. */
export const SAMPLE_NOTE = [
  'EX 101',
  '- HW 5 due Sun 11:59pm ET',
  '- Lab 4 report 11/24',
  '- forum post every Sunday',
  'EX 202',
  '- reply to 2 peers Tue',
  '- final essay Dec 11 5pm',
  'Personal',
  '- pay rent 12/1',
  '- dentist Thu 2:30?',
];
export const SAMPLE_REPLY = `HW 5 | EX 101 | Sun 11:59pm | ET |
Lab 4 report | EX 101 | 11/24 | |
Forum post | EX 101 | every Sunday | |
Reply to 2 peers | EX 202 | Tue | |
Final essay | EX 202 | Dec 11 5pm | |
Pay rent | Personal | 12/1 | |
Dentist | Personal | Thu 2:30? | | CHECK: time hard to read, could be 2:30 or 3:30`;

/** "Title | Course | Due date/time | Zone | Notes" lines, or JSON. Falls back to the paste parser. */
export function parseImport(text, ctx = {}) {
  // Chat replies often wrap the answer in ``` fences; drop those lines.
  const t = String(text ?? '')
    .split(/\r?\n/)
    .filter((l) => !/^\s*```/.test(l))
    .join('\n')
    .trim();
  if (!t) return { rows: [], format: null, error: null };
  if (/^[[{]/.test(t)) {
    try {
      const data = JSON.parse(t);
      const list = Array.isArray(data) ? data : Array.isArray(data.deadlines) ? data.deadlines : [data];
      return { rows: list.map((o) => fromJson(o, ctx)).filter(Boolean), format: 'json', error: null };
    } catch (e) {
      return { rows: [], format: 'json', error: `That looks like JSON but couldn't be read: ${e.message}` };
    }
  }
  const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // A "PHOTO: ..." line is Claude's note about photo quality, not an item.
  const photoNote = lines.filter((l) => /^PHOTO:/i.test(l)).map((l) => l.replace(/^PHOTO:\s*/i, '')).join(' ') || null;
  if (lines.some((l) => l.includes('|') && !/^PHOTO:/i.test(l))) {
    const rows = [];
    for (const l of lines) {
      if (!l.includes('|') || /^PHOTO:/i.test(l)) continue;
      const cells = l.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      if (/^title$/i.test(cells[0]) || cells.every((c) => /^:?-+:?$/.test(c) || !c)) continue; // header / markdown rule
      rows.push(fromCells(cells, ctx));
    }
    return { rows, format: 'lines', error: null, photoNote };
  }
  if (photoNote && lines.every((l) => /^PHOTO:/i.test(l))) return { rows: [], format: 'lines', error: null, photoNote };
  return { rows: parsePasted(t, ctx).map((r) => ({ ...r, source: 'imported' })), format: 'text', error: null };
}

function fromCells([title = '', course = '', due = '', zoneText = '', notes = '', type = ''], ctx) {
  const zone = zoneFrom(zoneText);
  const parsed = parseLine(`x ${due}`, { ...ctx, zone: zone ?? ctx.zone });
  const flags = parsed.flags.filter((f) => f !== 'no title');
  if (zoneText && !zone) flags.push(`unknown time zone "${zoneText}"`);
  // Photo replies mark shaky readings with "?" and a "CHECK:" note (see PHOTO_PROMPT).
  if (due.includes('?')) flags.push(`date/time not clearly readable: "${due.trim()}"`);
  if (title.includes('?')) flags.push('title not clearly readable');
  const check = /\bCHECK:\s*(.*)$/i.exec(notes);
  if (check) flags.push(`unsure: ${check[1].trim() || 'see notes'}`);
  if (/\bcrossed[ -]?out\b/i.test(notes)) flags.push('crossed out on the page');
  const doneOnPage = /(^|[;,.]\s*)(done|checked off)\b/i.test(notes.trim());
  if (doneOnPage) flags.push('checked off on the page: will be added as done');
  const hints = parsed.hints.filter((h) => !(zone && h.startsWith('no time zone')));
  return {
    ...parsed,
    title: title.trim(),
    course: course.trim() || parsed.course,
    zone: zone ?? parsed.zone,
    type: DEADLINE_TYPES.includes(type.trim().toLowerCase()) ? type.trim().toLowerCase() : guessType(`${title} ${notes}`),
    notes: notes.trim(),
    flags: title.trim() ? flags : [...flags, 'no title'],
    hints,
    raw: [title, course, due, zoneText, notes].join(' | '),
    source: 'imported',
    ...(doneOnPage ? { status: 'done' } : {}),
  };
}

function fromJson(o, ctx) {
  if (!o || typeof o !== 'object') return null;
  const title = String(o.title ?? o.name ?? '').trim();
  const zone = zoneFrom(o.originalTimezone ?? o.zone ?? o.timezone ?? o.tz) ?? null;
  const flags = [];
  const hints = [];
  let date = '';
  let time = '';
  const iso = o.dueAt ?? o.due ?? o.deadline ?? o.date ?? '';
  const exact = typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(iso);
  const tz = zone ?? ctx.zone ?? HOME_ZONE;
  let parsedRow = null;
  if (exact && !Number.isNaN(Date.parse(iso))) {
    const ts = Date.parse(iso);
    date = dateIn(ts, tz);
    time = o.allDay ? '' : timeIn(ts, tz);
  } else if (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    date = validDate(...iso.split('-').map(Number)) ? iso : '';
    if (!date) flags.push(`"${iso}" isn't a real date`);
    const tt = String(o.time ?? '').trim();
    if (tt) {
      const pr = parseLine(`x ${iso} ${tt}`, { ...ctx, zone: tz });
      time = pr.time;
      flags.push(...pr.flags.filter((f) => f !== 'no title'));
    }
  } else if (iso) {
    parsedRow = parseLine(`x ${iso} ${o.time ?? ''}`, { ...ctx, zone: tz });
    date = parsedRow.date;
    time = parsedRow.time;
    flags.push(...parsedRow.flags.filter((f) => f !== 'no title'));
    hints.push(...parsedRow.hints);
  } else flags.push('no date found');
  if (time && !zone) hints.push(`no time zone: using ${zoneShort(tz)}`);
  if (!title) flags.push('no title');

  let recurrence = { freq: 'none' };
  const r = o.recurrence ?? o.repeat;
  if (r && (r === 'weekly' || r.freq === 'weekly')) {
    const wd = typeof r === 'object' && r.weekday != null ? (typeof r.weekday === 'number' ? r.weekday : wdIndex(String(r.weekday))) : date ? weekdayOf(date) : null;
    if (wd === null || wd === undefined) flags.push('repeats weekly, but no weekday given');
    else recurrence = { freq: 'weekly', weekday: wd, until: (typeof r === 'object' && r.until) || '' };
  }
  const type = String(o.type ?? '').toLowerCase();
  const row = draft({
    title,
    course: String(o.course ?? o.category ?? ''),
    date,
    time: time ? { h: +time.slice(0, 2), mi: +time.slice(3, 5) } : null,
    zone: tz,
    type: DEADLINE_TYPES.includes(type) ? type : guessType(`${title} ${o.notes ?? ''}`),
    notes: String(o.notes ?? ''),
    recurrence,
    flags,
    hints,
    raw: JSON.stringify(o).slice(0, 200),
  });
  row.source = ['manual', 'pasted', 'image', 'imported'].includes(o.source) ? o.source : 'imported';
  if (o.id) {
    // a restored backup keeps its identity, status and done marks
    row.keepId = String(o.id);
    row.status = STATUSES.includes(o.status) ? o.status : 'todo';
    row.doneDates = Array.isArray(o.doneDates) ? o.doneDates.filter((d) => typeof d === 'string') : [];
    row.createdAt = Number(o.createdAt) || undefined;
    if (o.displayTimezone && zoneFrom(o.displayTimezone)) row.displayTimezone = zoneFrom(o.displayTimezone);
  }
  return row;
}

/** A blank row for typing one in by hand. */
export const blankRow = () => ({ ...draft({ title: '', flags: [], hints: [] }), source: 'manual' });

/* ---------- review row <-> saved deadline ---------- */

/** Can this row be saved? (A date and a title are required; nothing is ever filled in for you.) */
export const rowProblem = (row) => (!row.title.trim() ? 'needs a title' : !row.date ? 'needs a date' : null);

export function rowToDeadline(row, { now = Date.now(), id } = {}) {
  const [y, m, d] = row.date.split('-').map(Number);
  const allDay = !row.time;
  const [h, mi] = allDay ? [23, 59] : row.time.split(':').map(Number);
  const due = zonedToUtc(y, m, d, h, mi, row.zone);
  return {
    id: row.keepId ?? id,
    title: row.title.trim(),
    course: row.course.trim(),
    dueAt: new Date(due).toISOString(),
    allDay,
    dueDate: row.date,
    originalTimezone: row.zone,
    displayTimezone: row.displayTimezone ?? HOME_ZONE,
    type: row.type,
    status: row.status ?? 'todo',
    source: row.source ?? 'manual',
    notes: row.notes.trim(),
    recurrence:
      row.recurrence?.freq === 'weekly'
        ? { freq: 'weekly', weekday: weekdayOf(row.date), until: row.recurrence.until ?? '' }
        : { freq: 'none' },
    doneDates: row.doneDates ?? [],
    createdAt: row.createdAt ?? now,
  };
}

export function deadlineToRow(dl) {
  return {
    ...draft({
      title: dl.title,
      course: dl.course,
      date: dl.dueDate,
      time: dl.allDay ? null : (() => {
        const t = timeIn(Date.parse(dl.dueAt), dl.originalTimezone);
        return { h: +t.slice(0, 2), mi: +t.slice(3) };
      })(),
      zone: dl.originalTimezone,
      type: dl.type,
      notes: dl.notes,
      recurrence: dl.recurrence,
      flags: [],
      hints: [],
    }),
    keepId: dl.id,
    status: dl.status,
    source: dl.source,
    doneDates: dl.doneDates,
    createdAt: dl.createdAt,
    displayTimezone: dl.displayTimezone,
  };
}

/* ---------- occurrences (weekly repeats) ---------- */

/**
 * Every dated instance between `from` and `to` (epoch ms), plus recent missed ones.
 * Each: { key, id, deadline, date (YYYY-MM-DD in the original zone), at (ms), done, overdue }
 */
export function occurrences(deadlines, { now = Date.now(), days = 60, lookbackDays = 7, includeDone = true } = {}) {
  const out = [];
  const end = now + days * DAY;
  for (const dl of deadlines ?? []) {
    if (!dl?.dueAt || !dl.dueDate) continue;
    const base = Date.parse(dl.dueAt);
    if (dl.recurrence?.freq === 'weekly') {
      const tz = dl.originalTimezone;
      const t = timeIn(base, tz);
      const [h, mi] = t.split(':').map(Number);
      const startDate = dateIn(now - lookbackDays * DAY, tz);
      let date = dl.dueDate;
      if (date < startDate) {
        const gap = Math.ceil((Date.parse(startDate) - Date.parse(date)) / (7 * DAY));
        date = addDays(date, gap * 7);
      }
      for (let i = 0; i < 60; i++, date = addDays(date, 7)) {
        if (dl.recurrence.until && date > dl.recurrence.until) break;
        const [y, m, d] = date.split('-').map(Number);
        const at = zonedToUtc(y, m, d, h, mi, tz);
        if (at > end) break;
        const done = (dl.doneDates ?? []).includes(date);
        if (!includeDone && done) continue;
        out.push(occ(dl, date, at, done, now));
      }
    } else {
      const done = dl.status === 'done';
      if (!includeDone && done) continue;
      out.push(occ(dl, dl.dueDate, base, done, now));
    }
  }
  return out.sort((a, b) => a.at - b.at || a.deadline.title.localeCompare(b.deadline.title));
}

function occ(dl, date, at, done, now) {
  const overdue = !done && (dl.allDay ? date < dateIn(now, dl.originalTimezone) : at < now);
  return { key: `${dl.id}@${date}`, id: dl.id, deadline: dl, date, at, done, overdue };
}

/** The calendar day an occurrence belongs to, as seen in `tz` (all-day items keep their own date). */
export const occDay = (o, tz = HOME_ZONE) => (o.deadline.allDay ? o.date : dateIn(o.at, tz));

/** Board cards with a due date, shown alongside (read only here; they're edited on the board). */
export function cardOccurrences(cards, now = Date.now()) {
  const today = dateIn(now, HOME_ZONE);
  return (cards ?? [])
    .filter((c) => c.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(c.dueDate))
    .map((c) => {
      const [y, m, d] = c.dueDate.split('-').map(Number);
      return {
        key: `card:${c.id}`,
        id: c.id,
        card: c,
        deadline: { id: c.id, title: c.title, course: 'Board card', allDay: true, type: 'other', originalTimezone: HOME_ZONE },
        date: c.dueDate,
        at: zonedToUtc(y, m, d, 23, 59, HOME_ZONE),
        done: false,
        overdue: c.dueDate < today,
      };
    });
}

/* ---------- wording ---------- */

export function formatWhen(o, tz = HOME_ZONE) {
  const dl = o.deadline;
  const day = occDay(o, tz);
  const wd = WEEKDAYS[weekdayOf(day)];
  if (dl.allDay) return `${wd} ${shortDate(day)}`;
  const main = `${wd} ${shortDate(day)}, ${clock(o.at, tz)} ${zoneShort(tz)}`;
  if (dl.originalTimezone && dl.originalTimezone !== tz) {
    const od = dateIn(o.at, dl.originalTimezone);
    const odLabel = od !== day ? `${WEEKDAYS[weekdayOf(od)]} ` : '';
    return `${main} (${odLabel}${clock(o.at, dl.originalTimezone)} ${zoneShort(dl.originalTimezone)})`;
  }
  return main;
}

export function clock(ts, tz) {
  const t = timeIn(ts, tz);
  let h = +t.slice(0, 2);
  const mi = t.slice(3);
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${mi} ${ap}`;
}

/** Soft countdown: "in 3 hours", "tomorrow", "in 4 days", "was due yesterday". */
export function softCountdown(o, now = Date.now(), tz = HOME_ZONE) {
  const today = dateIn(now, tz);
  const day = occDay(o, tz);
  const dayDiff = Math.round((Date.parse(day) - Date.parse(today)) / DAY);
  if (o.done) return 'done';
  if (o.overdue) {
    if (dayDiff === 0) return o.deadline.allDay ? 'today' : 'earlier today';
    if (dayDiff === -1) return 'was due yesterday';
    return `was due ${-dayDiff} days ago`;
  }
  if (dayDiff === 0) {
    if (o.deadline.allDay) return 'today';
    const mins = Math.round((o.at - now) / 6e4);
    if (mins < 60) return `in ${Math.max(1, mins)} min`;
    const hrs = Math.round(mins / 60);
    return `in ${hrs} hour${hrs === 1 ? '' : 's'}`;
  }
  if (dayDiff === 1) return 'tomorrow';
  if (dayDiff < 14) return `in ${dayDiff} days`;
  const w = Math.round(dayDiff / 7);
  return `in ${w} weeks`;
}

/* ---------- duplicates ---------- */

const STOP = new Set(['the', 'a', 'an', 'to', 'for', 'of', 'on', 'in', 'and', 'my', 'due', 'submit', 'by', 'at', 'with']);
const words = (t) => new Set(String(t ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w)));
export function similarTitles(a, b) {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return false;
  let both = 0;
  for (const w of A) if (B.has(w)) both++;
  return both / Math.min(A.size, B.size) >= 0.75 || both / new Set([...A, ...B]).size >= 0.6;
}

/**
 * Marks each row that looks like something already saved (or an earlier row in the same batch).
 * Same title (or close) on the same day, or the same weekly repeat. Returns Map rowId -> reason.
 */
export function findDuplicates(rows, deadlines, cards = []) {
  const out = new Map();
  const existing = [
    ...(deadlines ?? []).map((d) => ({
      id: d.id,
      title: d.title,
      date: d.dueDate,
      weekly: d.recurrence?.freq === 'weekly' ? d.recurrence.weekday : null,
      label: 'already in your deadlines',
    })),
    ...(cards ?? []).filter((c) => c.dueDate).map((c) => ({ id: `card:${c.id}`, title: c.title, date: c.dueDate, weekly: null, label: 'already a board card' })),
  ];
  const seen = [];
  for (const r of rows) {
    if (r.keepId && (deadlines ?? []).some((d) => d.id === r.keepId)) {
      out.set(r.rowId, 'already saved (same id)');
      continue;
    }
    const rWeekly = r.recurrence?.freq === 'weekly' ? (r.date ? weekdayOf(r.date) : r.recurrence.weekday) : null;
    const match = (e) =>
      similarTitles(r.title, e.title) &&
      ((r.date && e.date === r.date) || (rWeekly !== null && e.weekly === rWeekly) || (!r.date && !e.date));
    const hit = existing.find(match);
    if (hit) out.set(r.rowId, hit.label);
    else if (seen.some(match)) out.set(r.rowId, 'repeated in this list');
    seen.push({ title: r.title, date: r.date, weekly: rWeekly });
  }
  return out;
}

/* ---------- .ics export ---------- */

const icsText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const icsUtc = (ts) => new Date(ts).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsDate = (dateStr) => dateStr.replace(/-/g, '');

/** Folds lines at 75 octets as RFC 5545 asks (counting UTF-8 bytes). */
function fold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts = [];
  let cur = '';
  let len = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (len + n > (parts.length ? 74 : 75)) {
      parts.push(cur);
      cur = '';
      len = 0;
    }
    cur += ch;
    len += n;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

/** US zones get a VTIMEZONE (rules since 2007) so weekly repeats keep their local time across DST. */
const VTZ = {
  'America/New_York': ['-0500', '-0400', 'EST', 'EDT'],
  'America/Chicago': ['-0600', '-0500', 'CST', 'CDT'],
  'America/Denver': ['-0700', '-0600', 'MST', 'MDT'],
  'America/Los_Angeles': ['-0800', '-0700', 'PST', 'PDT'],
};
function vtimezone(tz) {
  const [std, dst, stdName, dstName] = VTZ[tz];
  return [
    'BEGIN:VTIMEZONE',
    `TZID:${tz}`,
    'BEGIN:DAYLIGHT',
    `TZOFFSETFROM:${std}`,
    `TZOFFSETTO:${dst}`,
    `TZNAME:${dstName}`,
    'DTSTART:20070311T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
    'END:DAYLIGHT',
    'BEGIN:STANDARD',
    `TZOFFSETFROM:${dst}`,
    `TZOFFSETTO:${std}`,
    `TZNAME:${stdName}`,
    'DTSTART:20071104T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];
}
/** "DTSTART;TZID=America/Chicago:20261122T235900" for US zones, else a UTC time. */
function icsTime(prop, ts, tz) {
  if (!VTZ[tz]) return `${prop}:${icsUtc(ts)}`;
  const p = partsIn(ts, tz);
  const pad = (n) => String(n).padStart(2, '0');
  return `${prop};TZID=${tz}:${p.y}${pad(p.m)}${pad(p.d)}T${pad(p.h)}${pad(p.mi)}00`;
}

/**
 * One VEVENT per deadline (weekly ones use RRULE). Timed deadlines get alerts 1 day and 2 hours before;
 * all-day ones at 9 AM the day before.
 */
export function buildIcs(deadlines, now = Date.now()) {
  const L = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Momentum Board//Deadlines//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Deadlines',
  ];
  const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  const zones = new Set(deadlines.filter((d) => d?.dueAt && !d.allDay && VTZ[d.originalTimezone]).map((d) => d.originalTimezone));
  for (const tz of zones) L.push(...vtimezone(tz));
  for (const dl of deadlines) {
    if (!dl?.dueAt || !dl.dueDate) continue;
    const at = Date.parse(dl.dueAt);
    const title = `${dl.title}${dl.course ? ` (${dl.course})` : ''}`;
    const desc = [
      dl.notes,
      `Due ${dl.allDay ? dl.dueDate : `${clock(at, dl.originalTimezone)} ${zoneShort(dl.originalTimezone)}`}`,
      dl.type && `Type: ${dl.type}`,
    ]
      .filter(Boolean)
      .join('\n');
    L.push('BEGIN:VEVENT', `UID:${dl.id}@momentum-board`, `DTSTAMP:${icsUtc(now)}`, `SUMMARY:${icsText(title)}`);
    if (dl.allDay) {
      L.push(`DTSTART;VALUE=DATE:${icsDate(dl.dueDate)}`, `DTEND;VALUE=DATE:${icsDate(addDays(dl.dueDate, 1))}`);
    } else {
      L.push(icsTime('DTSTART', at, dl.originalTimezone), icsTime('DTEND', at, dl.originalTimezone));
    }
    if (dl.recurrence?.freq === 'weekly') {
      let rule = `RRULE:FREQ=WEEKLY;BYDAY=${BYDAY[dl.recurrence.weekday ?? weekdayOf(dl.dueDate)]}`;
      if (dl.recurrence.until) {
        const [y, m, d] = dl.recurrence.until.split('-').map(Number);
        rule += `;UNTIL=${icsUtc(zonedToUtc(y, m, d, 23, 59, dl.originalTimezone))}`;
      }
      L.push(rule);
      for (const done of dl.doneDates ?? []) {
        if (dl.allDay) L.push(`EXDATE;VALUE=DATE:${icsDate(done)}`);
        else {
          const [y, m, d] = done.split('-').map(Number);
          const t = timeIn(at, dl.originalTimezone).split(':').map(Number);
          L.push(icsTime('EXDATE', zonedToUtc(y, m, d, t[0], t[1], dl.originalTimezone), dl.originalTimezone));
        }
      }
    }
    if (dl.notes || desc) L.push(`DESCRIPTION:${icsText(desc)}`);
    if (dl.course) L.push(`CATEGORIES:${icsText(dl.course)}`);
    const alarms = dl.allDay ? ['-PT15H'] : ['-P1D', '-PT2H'];
    for (const trig of alarms) {
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(title)}`, `TRIGGER:${trig}`, 'END:VALARM');
    }
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

/** Saves text as a file on this device (nothing is sent anywhere). */
export function downloadFile(name, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
