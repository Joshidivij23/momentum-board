// The JD match engine (src/jdScore.js), its warning flags (src/postingRules.js) and the score fallback order
// (fitOf in src/careerOps.js). Fake profile and fake job descriptions only; settings are the committed defaults.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { band, scoreJd } from '../src/jdScore.js';
import { flagsFromText } from '../src/postingRules.js';

// A made-up candidate: some skills used in work bullets ("proven"), some only in the Skills list ("listed").
const PROFILE = {
  skills: ['C', 'Python', 'FreeRTOS', 'Git'],
  evidence:
    'Wrote firmware in C on STM32 with FreeRTOS. Drove sensors over SPI and I2C. Built CAN bus logging with Git and CMake. Debugged with JTAG and an oscilloscope.',
  maxYears: 3,
  compFloor: 50000,
  compTarget: 70000,
  graduation: '2027-05',
};

const JOB = { title: 'Backend Engineer', location: 'Austin, TX' };

// A strong fit for PROFILE: every skill asked for is proven, 1 year asked, US location.
const BASE = `About the role:
Build backend services for connected devices.
Requirements:
- 1+ years of experience in firmware development
- STM32 and FreeRTOS
- SPI, I2C and CAN
- JTAG debugging and oscilloscope use
- CMake and Git`;

const score = (text, job = {}) => scoreJd(text, { ...JOB, ...job }, PROFILE);
const dim = (m, id) => m.dims.find((d) => d.id === id);

test('no description or no profile gives no score', () => {
  assert.equal(scoreJd('', JOB, PROFILE), null);
  assert.equal(scoreJd(BASE, JOB, null), null);
});

test('bands: 4.5 Strong, 4.0 Apply, 3.5 Maybe, below that Skip', () => {
  assert.equal(band(4.5).label, 'Strong');
  assert.equal(band(4.4).label, 'Apply');
  assert.equal(band(4.0).label, 'Apply');
  assert.equal(band(3.9).label, 'Maybe');
  assert.equal(band(3.5).label, 'Maybe');
  assert.equal(band(3.4).label, 'Skip');
});

test('a strong fit scores high and hits no cap', () => {
  const m = score(BASE);
  assert.ok(m.score >= 4.0, `score ${m.score}`);
  assert.deepEqual(m.gates, []);
});

test('the four parts are weighted 45 / 20 / 20 / 15 and add up to the score', () => {
  const m = score(BASE);
  assert.deepEqual(
    m.dims.map((d) => [d.id, d.weight]),
    [['skills', 0.45], ['role', 0.2], ['level', 0.2], ['logistics', 0.15]]
  );
  const sum = m.dims.reduce((n, d) => n + d.score * d.weight, 0);
  assert.equal(m.score, Math.round(sum * 10) / 10);
});

test('a skill under Requirements is marked required; under Nice to have it is not', () => {
  const req = score(`${BASE}\n- FPGA`);
  const pref = score(`${BASE}\nNice to have:\n- FPGA`);
  assert.equal(req.skills.missing.find((s) => s.label === 'FPGA').required, true);
  assert.equal(pref.skills.missing.find((s) => s.label === 'FPGA').required, false);
});

test('a missing required skill costs about twice as much as a missing preferred one', () => {
  // Required lines weigh 2, preferred lines 1, so the missing FPGA takes a bigger share of the total.
  const req = score(`${BASE}\n- FPGA`);
  const pref = score(`${BASE}\nNice to have:\n- FPGA`);
  assert.ok(dim(req, 'skills').score < dim(pref, 'skills').score);
  assert.match(dim(req, 'skills').note, /^85%/);
  assert.match(dim(pref, 'skills').note, /^89%/);
});

test('an inline "is a plus" makes a line preferred even under Requirements', () => {
  const m = score(`${BASE}\n- FPGA experience is a plus`);
  assert.equal(m.skills.missing.find((s) => s.label === 'FPGA').required, false);
});

test('skill credit: proven in work 100%, Skills list only 60%, related skill 35%', () => {
  const proven = score('Requirements:\n- STM32');
  const listed = score('Requirements:\n- Python');
  const related = score('Requirements:\n- Zephyr'); // same family as FreeRTOS, which the profile has
  const missing = score('Requirements:\n- FPGA');
  assert.match(dim(proven, 'skills').note, /^100%/);
  assert.match(dim(listed, 'skills').note, /^60%/);
  assert.match(dim(related, 'skills').note, /^35%/);
  assert.match(dim(missing, 'skills').note, /^0%/);
  assert.equal(proven.skills.matched[0].have, 'proven');
  assert.equal(listed.skills.matched[0].have, 'listed');
  assert.equal(related.skills.related[0].have, 'related');
  assert.equal(missing.skills.missing[0].label, 'FPGA');
});

test('few skills named: the skills part is pulled toward the middle and the JD is marked thin', () => {
  const one = score('Requirements:\n- STM32');
  // Thin also means under 400 characters, so the full posting gets a longer (skill-free) intro.
  const intro = 'Example Co makes quiet, reliable devices for homes and small offices. '.repeat(4);
  const many = score(`${intro}\n${BASE}`);
  assert.ok(dim(one, 'skills').score < dim(many, 'skills').score, 'one matched skill is less certain than many');
  assert.equal(one.thin, true);
  assert.equal(many.thin, false);
});

test('EEO boilerplate is ignored', () => {
  const m = score(`${BASE}\nWe hire without regard to citizenship status or national origin.`);
  assert.equal(m.score, score(BASE).score);
  assert.deepEqual(m.warnings, []);
});

/* ---------- the eight hard caps: each one holds the score down whatever the skills say ---------- */

const CAPS = [
  ['export-control', 1.0, { text: '- Must be a U.S. citizen due to ITAR requirements' }],
  ['senior', 2.0, { job: { title: 'Senior Backend Engineer' } }],
  ['years', 2.0, { text: '- 6+ years of experience in embedded software' }],
  ['location', 2.0, { job: { location: 'Toronto, Canada' } }],
  ['off-target', 2.5, { job: { title: 'Sales Engineer' } }],
  ['research', 2.5, { job: { title: 'Research Scientist' } }],
  ['graduation', 3.0, { text: '- Expected graduation between December 2024 and June 2025' }],
  ['pay', 3.5, { text: 'Compensation:\n- The range is $30,000 - $40,000 per year' }],
];

for (const [id, cap, { text = '', job = {} }] of CAPS) {
  test(`cap "${id}" holds the score at ${cap} or below`, () => {
    const m = score(`${BASE}\n${text}`, job);
    const gate = m.gates.find((g) => g.id === id);
    assert.ok(gate, `expected the ${id} gate, got ${m.gates.map((g) => g.id).join(', ') || 'none'}`);
    assert.equal(gate.cap, cap);
    assert.ok(m.score <= cap, `score ${m.score} is above the ${cap} cap`);
  });
}

test('the strong base posting is above every cap, so each cap test really lowers it', () => {
  assert.ok(score(BASE).score > Math.max(...CAPS.map(([, cap]) => cap)));
});

test('years: "5 with a BS or 3 with an MS" takes the MS path; academic years count as preferred', () => {
  const ms = score(`${BASE}\n- 5+ years of experience with a BS, or 3+ years of experience with an MS`);
  assert.equal(ms.years.required, 3);
  assert.equal(ms.gates.some((g) => g.id === 'years'), false);
  const soft = score(`${BASE}\n- 5 years of experience, including internships or academic projects`);
  assert.equal(soft.years.required, 1);
  assert.equal(soft.years.preferred, 5);
});

test('years: company age and degree length are not experience', () => {
  const m = score(`${BASE}\n- Founded over 40 years ago, we value hands-on experience\n- A 4-year degree in engineering`);
  assert.equal(m.years.required, 1);
});

test('pay is never counted against an internship', () => {
  const m = score(`${BASE}\nCompensation:\n- The range is $30,000 - $40,000 per year`, { title: 'Backend Engineer Intern' });
  assert.equal(m.gates.some((g) => g.id === 'pay'), false);
});

test('no sponsorship is a warning to ask the recruiter, not a cap', () => {
  const m = score(`${BASE}\n- We are unable to sponsor work visas for this role`);
  assert.equal(m.gates.length, 0);
  assert.ok(m.warnings.some((w) => w.id === 'no-sponsorship' && w.askRecruiter));
  assert.ok(dim(m, 'logistics').score < dim(score(BASE), 'logistics').score);
});

/* ---------- warning flags on postings (src/postingRules.js) ---------- */

test('flags: export control, no sponsorship and 5+ years, each with its quote', () => {
  const flags = flagsFromText('Great team. This role requires ITAR compliance. We will not sponsor visas. Requires 7+ years of experience.');
  assert.deepEqual(flags.map((f) => f.id), ['export-control', 'no-sponsorship', 'years']);
  assert.match(flags[0].quote, /ITAR/);
});

test('flags: "3-5 years" is not a 5+ years flag, and EEO wording is not a sponsorship rule', () => {
  assert.deepEqual(flagsFromText('Requires 3-5 years of experience.'), []);
  assert.deepEqual(flagsFromText('Applicants are considered without regard to citizenship status.'), []);
});

/* ---------- which score a role shows (fitOf in src/careerOps.js) ---------- */

test('score order: career-ops evaluation, then JD match, then pre-screen rank, then a marked title guess', async () => {
  // careerOps.js reads the last synced profile from localStorage when it loads.
  globalThis.localStorage = {
    getItem: (k) => (k === 'momentum-board/profile' ? JSON.stringify(PROFILE) : null),
    setItem() {},
  };
  const { fitOf } = await import('../src/careerOps.js');
  const jd = 'Requirements:\n- STM32 and FreeRTOS';

  const evaluated = fitOf({ title: 'Backend Engineer', score: 4.2, scoreKind: 'evaluation', description: jd });
  assert.deepEqual(evaluated, { score: 4.2, est: false, kind: 'career-ops' });

  const withText = fitOf({ title: 'Backend Engineer', score: 3.1, scoreKind: 'pre-screen', description: jd });
  assert.equal(withText.kind, 'jd');
  assert.equal(withText.score, scoreJd(jd, { title: 'Backend Engineer' }, PROFILE).score);

  const preScreen = fitOf({ title: 'Backend Engineer', score: 3.1, scoreKind: 'pre-screen' });
  assert.deepEqual(preScreen, { score: 3.1, est: false, kind: 'career-ops' });

  const guess = fitOf({ title: 'Backend Engineer Intern' });
  assert.equal(guess.kind, 'title');
  assert.equal(guess.est, true);
  assert.ok(fitOf({ title: 'Senior Backend Engineer' }).score < guess.score);
});
